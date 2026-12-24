import { Product, ProductCostBatch } from '../types';
import { DB } from './storage';

const BATCH_CACHE_KEY = 'product_cost_batches_map';

/**
 * Persist cost batches locally indexed by productId so cloud product pulls
 * (when Supabase `products` table lacks `cost_batches` column) never wipe FIFO layers.
 */
export function saveProductBatchesCache(products: Product[]): void {
  const map: Record<string, ProductCostBatch[]> = {};
  for (const p of products) {
    if (p.costBatches && p.costBatches.length > 0) {
      map[p.id] = p.costBatches;
    }
  }
  DB.set(BATCH_CACHE_KEY, map);
}

export function getProductBatchesCache(): Record<string, ProductCostBatch[]> {
  return DB.get<Record<string, ProductCostBatch[]>>(BATCH_CACHE_KEY, {}) || {};
}

/**
 * Normalize FIFO batches so sum(qtyRemaining) matches product.stock whenever stock > 0.
 * Preserves oldest-first order.
 */
export function normalizeBatchesForProduct(product: Product): ProductCostBatch[] {
  const stock = Math.max(0, Number(product.stock) || 0);
  const fallbackBuy = Math.max(0, Number(product.buy) || 0);

  if (stock <= 0) {
    return [];
  }

  const rawBatches = (product.costBatches || [])
    .filter((b) => Number(b.qtyRemaining) > 0)
    .map((b) => ({
      ...b,
      qtyRemaining: Number(b.qtyRemaining) || 0,
      unitCost: Math.max(0, Number(b.unitCost) || 0)
    }));

  if (rawBatches.length === 0) {
    return [
      {
        id: `base-${product.id}`,
        date: product.updated_at || new Date(0).toISOString(),
        qtyRemaining: stock,
        unitCost: fallbackBuy
      }
    ];
  }

  const batchSum = rawBatches.reduce((sum, b) => sum + b.qtyRemaining, 0);

  if (batchSum === stock) {
    return rawBatches;
  }

  if (batchSum < stock) {
    const diff = stock - batchSum;
    const lastBatch = rawBatches[rawBatches.length - 1];
    if (lastBatch && lastBatch.unitCost === fallbackBuy) {
      return rawBatches.map((b, idx) =>
        idx === rawBatches.length - 1 ? { ...b, qtyRemaining: b.qtyRemaining + diff } : b
      );
    }
    return [
      ...rawBatches,
      {
        id: `adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date: product.updated_at || new Date().toISOString(),
        qtyRemaining: diff,
        unitCost: fallbackBuy
      }
    ];
  }

  // batchSum > stock: trim oldest-first (FIFO)
  let excess = batchSum - stock;
  const trimmed: ProductCostBatch[] = [];
  for (const b of rawBatches) {
    if (excess <= 0) {
      trimmed.push(b);
      continue;
    }
    if (b.qtyRemaining <= excess) {
      excess -= b.qtyRemaining;
    } else {
      trimmed.push({ ...b, qtyRemaining: b.qtyRemaining - excess });
      excess = 0;
    }
  }
  return trimmed;
}

/**
 * Active FIFO cost per unit = oldest non-empty batch unitCost (or product.buy if stock is 0).
 */
export function getActiveFifoUnitCost(product: Product): number {
  const batches = normalizeBatchesForProduct(product);
  if (batches.length > 0) {
    return batches[0].unitCost;
  }
  return Math.max(0, Number(product.buy) || 0);
}

/**
 * Total inventory asset value of a product across all remaining FIFO batches.
 */
export function getProductInventoryValue(product: Product): number {
  const batches = normalizeBatchesForProduct(product);
  if (batches.length === 0) return 0;
  return batches.reduce((sum, b) => sum + b.qtyRemaining * b.unitCost, 0);
}

/**
 * Simulate FIFO COGS calculation for selling `qty` units without mutating the product.
 */
export function calculateFifoCogsForQty(
  product: Product | undefined,
  qty: number,
  fallbackBuy: number = 0
): {
  totalCost: number;
  averageUnitCost: number;
  activeUnitCost: number;
  breakdown: { qty: number; unitCost: number }[];
} {
  const cleanQty = Math.max(0, Number(qty) || 0);
  if (!product) {
    const unit = Math.max(0, Number(fallbackBuy) || 0);
    return {
      totalCost: unit * cleanQty,
      averageUnitCost: unit,
      activeUnitCost: unit,
      breakdown: cleanQty > 0 ? [{ qty: cleanQty, unitCost: unit }] : []
    };
  }

  const batches = normalizeBatchesForProduct(product);
  const activeUnitCost = batches.length > 0 ? batches[0].unitCost : Math.max(0, Number(product.buy) || fallbackBuy);

  if (cleanQty <= 0) {
    return {
      totalCost: 0,
      averageUnitCost: activeUnitCost,
      activeUnitCost,
      breakdown: []
    };
  }

  let remainingToTake = cleanQty;
  let totalCost = 0;
  const breakdown: { qty: number; unitCost: number }[] = [];

  for (const b of batches) {
    if (remainingToTake <= 0) break;
    const take = Math.min(remainingToTake, b.qtyRemaining);
    if (take > 0) {
      totalCost += take * b.unitCost;
      breakdown.push({ qty: take, unitCost: b.unitCost });
      remainingToTake -= take;
    }
  }

  // If cart qty somehow exceeds known batches, use last batch's cost or product.buy
  if (remainingToTake > 0) {
    const tailCost = batches.length > 0 ? batches[batches.length - 1].unitCost : activeUnitCost;
    totalCost += remainingToTake * tailCost;
    breakdown.push({ qty: remainingToTake, unitCost: tailCost });
  }

  return {
    totalCost,
    averageUnitCost: totalCost / cleanQty,
    activeUnitCost,
    breakdown
  };
}

/**
 * Consume `qty` units from a product using FIFO (oldest batch first).
 * Updates `stock`, `costBatches`, and automatically shifts `buy` to the next active batch cost!
 */
export function consumeFifoFromProduct(
  product: Product,
  qty: number
): { updatedProduct: Product; totalCost: number } {
  const cleanQty = Math.max(0, Number(qty) || 0);
  const batches = normalizeBatchesForProduct(product);

  if (cleanQty <= 0) {
    return {
      updatedProduct: {
        ...product,
        costBatches: batches,
        buy: batches.length > 0 ? batches[0].unitCost : product.buy
      },
      totalCost: 0
    };
  }

  let remainingToConsume = cleanQty;
  let totalCost = 0;
  const nextBatches: ProductCostBatch[] = [];
  let lastConsumedCost = Math.max(0, Number(product.buy) || 0);

  for (const b of batches) {
    if (remainingToConsume <= 0) {
      nextBatches.push(b);
      continue;
    }
    const take = Math.min(remainingToConsume, b.qtyRemaining);
    totalCost += take * b.unitCost;
    lastConsumedCost = b.unitCost;
    remainingToConsume -= take;

    const leftover = b.qtyRemaining - take;
    if (leftover > 0) {
      nextBatches.push({ ...b, qtyRemaining: leftover });
    }
  }

  if (remainingToConsume > 0) {
    totalCost += remainingToConsume * lastConsumedCost;
  }

  const nextStock = Math.max(0, Number(product.stock || 0) - cleanQty);
  const nextActiveBuy = nextBatches.length > 0 ? nextBatches[0].unitCost : lastConsumedCost;

  return {
    updatedProduct: {
      ...product,
      stock: nextStock,
      buy: nextActiveBuy,
      costBatches: nextBatches,
      updated_at: new Date().toISOString()
    },
    totalCost
  };
}

/**
 * Add newly restocked units as a NEW FIFO cost batch without overwriting remaining older batches.
 * Example: 3 pcs @ 20000 remaining + 10 pcs @ 18000 restocked ->
 * keeps [3 @ 20000, 10 @ 18000] with active buy = 20000 until those 3 pcs are sold!
 */
export function restockProductFifo(
  product: Product,
  addQty: number,
  unitCost: number,
  purchaseId?: string,
  date?: string
): Product {
  const cleanQty = Math.max(0, Number(addQty) || 0);
  const cleanCost = Math.max(0, Number(unitCost) || 0);
  const existingBatches = normalizeBatchesForProduct(product);

  if (cleanQty <= 0) {
    return {
      ...product,
      costBatches: existingBatches
    };
  }

  const nowIso = date || new Date().toISOString();
  const nextBatches: ProductCostBatch[] = [...existingBatches];

  // If this restock matches an existing purchaseId (e.g. during edit), update in place
  if (purchaseId) {
    const existingPurchaseIdx = nextBatches.findIndex((b) => b.purchaseId === purchaseId);
    if (existingPurchaseIdx >= 0) {
      nextBatches[existingPurchaseIdx] = {
        ...nextBatches[existingPurchaseIdx],
        qtyRemaining: nextBatches[existingPurchaseIdx].qtyRemaining + cleanQty,
        unitCost: cleanCost > 0 ? cleanCost : nextBatches[existingPurchaseIdx].unitCost
      };
      const totalStock = nextBatches.reduce((s, b) => s + b.qtyRemaining, 0);
      return {
        ...product,
        stock: totalStock,
        buy: nextBatches[0].unitCost,
        costBatches: nextBatches,
        updated_at: nowIso
      };
    }
  }

  const lastBatch = nextBatches[nextBatches.length - 1];
  const resolvedCost = cleanCost > 0 ? cleanCost : Math.max(0, Number(product.buy) || 0);

  // Merge with trailing batch ONLY if same purchaseId-less or identical cost & same restock wave,
  // otherwise append distinct FIFO batch layer
  if (lastBatch && lastBatch.unitCost === resolvedCost && !purchaseId && !lastBatch.purchaseId) {
    nextBatches[nextBatches.length - 1] = {
      ...lastBatch,
      qtyRemaining: lastBatch.qtyRemaining + cleanQty
    };
  } else {
    nextBatches.push({
      id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      purchaseId,
      date: nowIso,
      qtyRemaining: cleanQty,
      unitCost: resolvedCost
    });
  }

  const nextStock = nextBatches.reduce((sum, b) => sum + b.qtyRemaining, 0);
  const nextActiveBuy = nextBatches.length > 0 ? nextBatches[0].unitCost : resolvedCost;

  return {
    ...product,
    stock: nextStock,
    buy: nextActiveBuy,
    costBatches: nextBatches,
    updated_at: nowIso
  };
}

/**
 * Restore units back into FIFO batches (e.g. transaction void, edit qty reduction, or stock-out revert).
 */
export function restoreFifoToProduct(
  product: Product,
  restoreQty: number,
  unitCost?: number,
  date?: string
): Product {
  const cleanQty = Math.max(0, Number(restoreQty) || 0);
  const existingBatches = normalizeBatchesForProduct(product);
  if (cleanQty <= 0) return product;

  const resolvedCost =
    unitCost !== undefined && unitCost >= 0
      ? unitCost
      : existingBatches.length > 0
      ? existingBatches[0].unitCost
      : Math.max(0, Number(product.buy) || 0);

  const nextBatches = [...existingBatches];
  if (nextBatches.length > 0 && nextBatches[0].unitCost === resolvedCost) {
    nextBatches[0] = {
      ...nextBatches[0],
      qtyRemaining: nextBatches[0].qtyRemaining + cleanQty
    };
  } else {
    // Prepend restored older units so FIFO order stays consistent
    nextBatches.unshift({
      id: `restore-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: date || new Date().toISOString(),
      qtyRemaining: cleanQty,
      unitCost: resolvedCost
    });
  }

  const nextStock = nextBatches.reduce((s, b) => s + b.qtyRemaining, 0);
  return {
    ...product,
    stock: nextStock,
    buy: nextBatches.length > 0 ? nextBatches[0].unitCost : resolvedCost,
    costBatches: nextBatches,
    updated_at: new Date().toISOString()
  };
}

/**
 * Adjust batches when an existing purchase record is edited or deleted.
 */
export function adjustProductFifoForPurchaseEdit(
  product: Product,
  purchaseId: string,
  oldQty: number,
  newQty: number,
  newUnitCost: number
): Product {
  const existingBatches = normalizeBatchesForProduct(product);
  const idx = existingBatches.findIndex((b) => b.purchaseId === purchaseId);

  if (idx >= 0) {
    const target = existingBatches[idx];
    const delta = newQty - oldQty;
    const updatedQty = Math.max(0, target.qtyRemaining + delta);
    const nextBatches = existingBatches
      .map((b, i) =>
        i === idx
          ? {
              ...b,
              qtyRemaining: updatedQty,
              unitCost: newUnitCost > 0 ? newUnitCost : b.unitCost
            }
          : b
      )
      .filter((b) => b.qtyRemaining > 0);

    const nextStock = Math.max(0, Number(product.stock || 0) + delta);
    const nextBuy = nextBatches.length > 0 ? nextBatches[0].unitCost : newUnitCost > 0 ? newUnitCost : product.buy;

    return {
      ...product,
      stock: nextStock,
      buy: nextBuy,
      costBatches: nextBatches,
      updated_at: new Date().toISOString()
    };
  }

  // Fallback if purchaseId batch wasn't tagged (legacy purchase)
  const delta = newQty - oldQty;
  if (delta > 0) {
    return restockProductFifo(product, delta, newUnitCost, purchaseId);
  }
  if (delta < 0) {
    const { updatedProduct } = consumeFifoFromProduct(product, Math.abs(delta));
    return updatedProduct;
  }
  return product;
}

/**
 * Reconcile manual product edit in ProductManagement with FIFO batches.
 */
export function applyManualStockAndCostEdit(
  existing: Product | undefined,
  nextStock: number,
  nextBuy: number,
  productId: string
): { costBatches: ProductCostBatch[]; activeBuy: number } {
  const cleanStock = Math.max(0, Number(nextStock) || 0);
  const cleanBuy = Math.max(0, Number(nextBuy) || 0);

  if (!existing) {
    return {
      costBatches:
        cleanStock > 0
          ? [
              {
                id: `base-${productId}`,
                date: new Date().toISOString(),
                qtyRemaining: cleanStock,
                unitCost: cleanBuy
              }
            ]
          : [],
      activeBuy: cleanBuy
    };
  }

  const prevBatches = normalizeBatchesForProduct(existing);
  if (cleanStock <= 0) {
    return { costBatches: [], activeBuy: cleanBuy };
  }

  if (prevBatches.length <= 1) {
    return {
      costBatches: [
        {
          id: prevBatches[0]?.id || `base-${productId}`,
          purchaseId: prevBatches[0]?.purchaseId,
          date: prevBatches[0]?.date || new Date().toISOString(),
          qtyRemaining: cleanStock,
          unitCost: cleanBuy
        }
      ],
      activeBuy: cleanBuy
    };
  }

  // Multiple batches exist: update oldest active batch cost if user changed `buy`
  const oldActiveCost = prevBatches[0].unitCost;
  let working = prevBatches.map((b, i) =>
    i === 0 && cleanBuy !== oldActiveCost ? { ...b, unitCost: cleanBuy } : b
  );

  const prevSum = working.reduce((s, b) => s + b.qtyRemaining, 0);
  if (cleanStock > prevSum) {
    const diff = cleanStock - prevSum;
    working = [
      ...working,
      {
        id: `adj-${Date.now()}`,
        date: new Date().toISOString(),
        qtyRemaining: diff,
        unitCost: cleanBuy
      }
    ];
  } else if (cleanStock < prevSum) {
    let toRemove = prevSum - cleanStock;
    const trimmed: ProductCostBatch[] = [];
    for (const b of working) {
      if (toRemove <= 0) {
        trimmed.push(b);
      } else if (b.qtyRemaining <= toRemove) {
        toRemove -= b.qtyRemaining;
      } else {
        trimmed.push({ ...b, qtyRemaining: b.qtyRemaining - toRemove });
        toRemove = 0;
      }
    }
    working = trimmed;
  }

  return {
    costBatches: working,
    activeBuy: working.length > 0 ? working[0].unitCost : cleanBuy
  };
}

/**
 * Reconcile a remote product fetched from Supabase with locally cached FIFO batches
 * so stock changes from other devices advance/append FIFO batches seamlessly.
 */
export function reconcileRemoteProductWithLocalBatches(
  remoteProd: Product,
  localBatches?: ProductCostBatch[]
): Product {
  if (remoteProd.costBatches && remoteProd.costBatches.length > 0) {
    const normalized = normalizeBatchesForProduct(remoteProd);
    return {
      ...remoteProd,
      costBatches: normalized,
      buy: normalized.length > 0 ? normalized[0].unitCost : remoteProd.buy
    };
  }

  const cached = localBatches && localBatches.length > 0 ? localBatches : [];
  if (cached.length === 0) {
    return {
      ...remoteProd,
      costBatches: normalizeBatchesForProduct(remoteProd)
    };
  }

  const cachedSum = cached.reduce((s, b) => s + (Number(b.qtyRemaining) || 0), 0);
  const remoteStock = Math.max(0, Number(remoteProd.stock) || 0);

  if (remoteStock === cachedSum) {
    const activeBuy = cached.length > 0 ? cached[0].unitCost : remoteProd.buy;
    return {
      ...remoteProd,
      buy: activeBuy,
      costBatches: cached
    };
  }

  if (remoteStock < cachedSum) {
    const delta = cachedSum - remoteStock;
    const { updatedProduct } = consumeFifoFromProduct(
      { ...remoteProd, stock: cachedSum, costBatches: cached },
      delta
    );
    return {
      ...remoteProd,
      stock: remoteStock,
      buy: updatedProduct.buy,
      costBatches: updatedProduct.costBatches
    };
  }

  // remoteStock > cachedSum: another device restocked or adjusted stock up
  const added = remoteStock - cachedSum;
  const restocked = restockProductFifo(
    { ...remoteProd, stock: cachedSum, costBatches: cached },
    added,
    Number(remoteProd.buy) || 0
  );
  return {
    ...remoteProd,
    stock: remoteStock,
    buy: restocked.buy,
    costBatches: restocked.costBatches
  };
}

/**
 * Check if a product's retail or grosir selling price is below active FIFO modal cost.
 */
export function checkProductPriceHealth(product: Product): {
  activeBuy: number;
  retailBelowCost: boolean;
  grosirBelowCost: boolean;
  hasAnyIssue: boolean;
  retailDeficit: number;
  grosirDeficit: number;
} {
  const activeBuy = getActiveFifoUnitCost(product);
  const retail = Number(product.retail) || 0;
  const grosir = Number(product.grosir) || 0;
  const retailBelowCost = activeBuy > 0 && retail < activeBuy;
  const grosirBelowCost = activeBuy > 0 && grosir > 0 && grosir < activeBuy;
  return {
    activeBuy,
    retailBelowCost,
    grosirBelowCost,
    hasAnyIssue: retailBelowCost || grosirBelowCost,
    retailDeficit: retailBelowCost ? activeBuy - retail : 0,
    grosirDeficit: grosirBelowCost ? activeBuy - grosir : 0
  };
}
