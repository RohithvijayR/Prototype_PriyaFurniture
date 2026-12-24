import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowDownUp,
  Clock,
  Edit3,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useAuthorization } from '../../contexts/AuthorizationContext';
import {
  AdminErpError,
  adjustAdminInventoryStock,
  fetchAdminInventory,
  saveAdminInventoryItem,
} from '../../services/adminErpService';
import type {
  AdminInventoryItemRecord,
  AdjustAdminInventoryStockInput,
  InventoryCategory,
  UpsertAdminInventoryItemInput,
} from '../../types/adminErp';
import {
  AdminEmptyState,
  AdminErrorState,
  AdminGlassPanel,
  AdminLoadingRows,
  AdminModal,
  AdminPageHeader,
  AdminSlideOver,
  formatDateTime,
  formatInr,
  formatStatusLabel,
} from '../../components/admin/AdminUiPrimitives';

const CATEGORY_LABELS: Record<InventoryCategory, string> = {
  raw_material: 'Raw Materials (MS / Wood)',
  hardware_hydraulic: 'Hydraulics & Hardware',
  upholstery_foam: 'Upholstery & Foam',
  ceramic_plumbing: 'Ceramic Basins & Plumbing',
  finished_goods: 'Finished Goods',
};

function emptyItemForm(): UpsertAdminInventoryItemInput {
  return {
    sku: '',
    name: '',
    category: 'hardware_hydraulic',
    unit: 'pcs',
    quantityOnHand: 0,
    reservedQuantity: 0,
    reorderLevel: 10,
    unitCostInr: 0,
    supplierName: '',
    location: '',
    notes: '',
  };
}

export function AdminInventoryPage() {
  const [searchParams] = useSearchParams();
  const { hasPermission } = useAuthorization();
  const canAdjust = hasPermission('inventory.adjust');

  const [items, setItems] = useState<AdminInventoryItemRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AdminErpError | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | InventoryCategory>('all');
  const [lowStockOnly, setLowStockOnly] = useState(() => {
    const param = searchParams.get('lowStock');
    return param === '1' || param === 'true';
  });
  const [feedback, setFeedback] = useState<string | null>(null);

  // Item create/edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AdminInventoryItemRecord | null>(null);
  const [formState, setFormState] = useState<UpsertAdminInventoryItemInput>(emptyItemForm);
  const [savingItem, setSavingItem] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Detail slide-over + stock adjustment
  const [selectedItem, setSelectedItem] = useState<AdminInventoryItemRecord | null>(null);
  const [moveType, setMoveType] = useState<AdjustAdminInventoryStockInput['type']>('inward');
  const [moveQty, setMoveQty] = useState('');
  const [moveRef, setMoveRef] = useState('');
  const [moveNote, setMoveNote] = useState('');
  const [adjusting, setAdjusting] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminInventory();
      setItems(res.items);
      setSelectedItem((prev) => (prev ? res.items.find((i) => i.id === prev.id) ?? null : null));
    } catch (err) {
      setError(
        err instanceof AdminErpError
          ? err
          : new AdminErpError('unknown', 'Unable to load inventory records.')
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const available = Math.max(0, item.quantityOnHand - item.reservedQuantity);
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (lowStockOnly && available > item.reorderLevel) return false;
      if (!q) return true;
      return (
        item.sku.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.supplierName.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q)
      );
    });
  }, [items, categoryFilter, lowStockOnly, searchQuery]);

  const kpis = useMemo(() => {
    let lowStockCount = 0;
    let totalReserved = 0;
    let totalValuation = 0;
    for (const item of items) {
      const available = Math.max(0, item.quantityOnHand - item.reservedQuantity);
      if (available <= item.reorderLevel) lowStockCount += 1;
      totalReserved += item.reservedQuantity;
      totalValuation += item.quantityOnHand * item.unitCostInr;
    }
    return { lowStockCount, totalReserved, totalValuation };
  }, [items]);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormState(emptyItemForm());
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (item: AdminInventoryItemRecord) => {
    setEditingItem(item);
    setFormState({
      id: item.id,
      sku: item.sku,
      name: item.name,
      category: item.category,
      unit: item.unit,
      quantityOnHand: item.quantityOnHand,
      reservedQuantity: item.reservedQuantity,
      reorderLevel: item.reorderLevel,
      unitCostInr: item.unitCostInr,
      supplierName: item.supplierName,
      location: item.location,
      notes: item.notes,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveItem = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    if (!formState.sku.trim() || !formState.name.trim()) {
      setFormError('SKU code and material / component name are required.');
      return;
    }
    setSavingItem(true);
    try {
      const { item } = await saveAdminInventoryItem({
        ...formState,
        sku: formState.sku.trim().toUpperCase(),
        name: formState.name.trim(),
        unit: formState.unit.trim() || 'pcs',
        supplierName: formState.supplierName?.trim() || '',
        location: formState.location?.trim() || '',
        notes: formState.notes?.trim() || '',
      });
      setModalOpen(false);
      setFeedback(
        editingItem
          ? `Updated inventory item ${item.sku} — ${item.name}.`
          : `Added ${item.sku} — ${item.name} to workshop stores.`
      );
      await loadInventory();
    } catch (err) {
      setFormError(
        err instanceof AdminErpError ? err.message : 'Unable to save inventory record.'
      );
    } finally {
      setSavingItem(false);
    }
  };

  const handleStockAdjustment = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedItem) return;
    setAdjustError(null);
    const qty = Number(moveQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setAdjustError('Enter a valid positive quantity.');
      return;
    }

    setAdjusting(true);
    try {
      const { item } = await adjustAdminInventoryStock({
        itemId: selectedItem.id,
        type: moveType,
        quantity: qty,
        reference: moveRef.trim() || undefined,
        note: moveNote.trim() || undefined,
      });
      setSelectedItem(item);
      setMoveQty('');
      setMoveRef('');
      setMoveNote('');
      setFeedback(
        `Recorded ${formatStatusLabel(moveType)} movement for ${item.sku} (On hand: ${item.quantityOnHand} ${item.unit}).`
      );
      await loadInventory();
    } catch (err) {
      setAdjustError(
        err instanceof AdminErpError ? err.message : 'Unable to adjust stock quantity.'
      );
    } finally {
      setAdjusting(false);
    }
  };

  return (
    <div className="space-y-6">
      <AdminPageHeader
        eyebrow="Operations · Workshop Stores"
        title="Inventory Management"
        description="Track frames, hydraulic pumps, ceramic basins, foam, leatherette rolls, and finished goods with reorder thresholds, order reservations, and atomic stock movement logs."
        actions={
          <>
            <button
              type="button"
              onClick={() => void loadInventory()}
              disabled={loading}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium bg-white/80 dark:bg-slate-800/80 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            {canAdjust && (
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Stock Item</span>
              </button>
            )}
          </>
        }
      />

      {feedback && (
        <div
          role="status"
          className="px-4 py-3 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/40 text-xs sm:text-sm text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-medium underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Tracked SKUs</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {items.length}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Low Stock Alerts</p>
          <p
            className={`mt-1 font-display text-2xl font-medium tabular-nums ${
              kpis.lowStockCount > 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {kpis.lowStockCount}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Reserved for Orders</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#9B4D17] dark:text-amber-400 tabular-nums">
            {kpis.totalReserved}
          </p>
        </AdminGlassPanel>
        <AdminGlassPanel className="p-4">
          <p className="text-xs text-[#586070] dark:text-slate-400">Stock Valuation</p>
          <p className="mt-1 font-display text-2xl font-medium text-[#202735] dark:text-slate-100 tabular-nums">
            {formatInr(kpis.totalValuation)}
          </p>
        </AdminGlassPanel>
      </section>

      {/* Filters */}
      <AdminGlassPanel className="p-4">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-[#586070] dark:text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search SKU, component name, supplier, or rack location..."
              className="w-full pl-10 pr-4 py-2 rounded-xl text-sm bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Filter by inventory category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'all' | InventoryCategory)}
              className="px-3 py-2 rounded-xl text-xs font-medium bg-white/90 dark:bg-slate-900/90 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
            >
              <option value="all">All Categories</option>
              {(Object.keys(CATEGORY_LABELS) as InventoryCategory[]).map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-2 text-xs text-[#202735] dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={lowStockOnly}
                onChange={(e) => setLowStockOnly(e.target.checked)}
                className="accent-[#9B4D17]"
              />
              <span>Low stock only</span>
            </label>
          </div>
        </div>
      </AdminGlassPanel>

      {/* Inventory Table */}
      {loading ? (
        <AdminGlassPanel>
          <AdminLoadingRows rows={6} />
        </AdminGlassPanel>
      ) : error ? (
        <AdminErrorState
          code={error.code}
          message={error.message}
          onRetry={() => void loadInventory()}
        />
      ) : filteredItems.length === 0 ? (
        <AdminGlassPanel>
          <AdminEmptyState
            title={items.length === 0 ? 'No workshop stock items yet' : 'No matching stock items'}
            description={
              items.length === 0
                ? 'Add hydraulic pumps, ceramic basins, upholstery rolls, MS frames, or finished units to begin tracking live inventory and reorder thresholds.'
                : 'Adjust your search keywords, category, or low-stock filter.'
            }
            action={
              canAdjust ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add First Stock Item</span>
                </button>
              ) : undefined
            }
          />
        </AdminGlassPanel>
      ) : (
        <AdminGlassPanel className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E9E0D3] dark:border-slate-800 text-[11px] uppercase tracking-wider text-[#586070] dark:text-slate-400">
                  <th className="py-3 px-5 font-medium">SKU &amp; Item</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium text-right">On Hand</th>
                  <th className="py-3 px-4 font-medium text-right">Reserved / Avail.</th>
                  <th className="py-3 px-4 font-medium text-right">Reorder At</th>
                  <th className="py-3 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE8DC] dark:divide-slate-800/80 text-sm">
                {filteredItems.map((item) => {
                  const available = Math.max(0, item.quantityOnHand - item.reservedQuantity);
                  const isLow = available <= item.reorderLevel;
                  return (
                    <tr
                      key={item.id}
                      onClick={() => {
                        setAdjustError(null);
                        setSelectedItem(item);
                      }}
                      className="hover:bg-[#FAF8F4]/70 dark:hover:bg-slate-800/40 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#9B4D17] dark:text-amber-400">
                            {item.sku}
                          </span>
                          {isLow && (
                            <AlertTriangle
                              className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0"
                              aria-label="Low stock alert"
                            />
                          )}
                        </div>
                        <div className="font-medium text-[#202735] dark:text-slate-100">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-[#586070] dark:text-slate-400">
                          {[item.supplierName, item.location].filter(Boolean).join(' · ') || 'Workshop store'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-[#586070] dark:text-slate-300">
                        {CATEGORY_LABELS[item.category]}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold tabular-nums text-[#202735] dark:text-slate-100">
                        {item.quantityOnHand} {item.unit}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">
                        <div className="text-[#586070] dark:text-slate-400">
                          Res: {item.reservedQuantity}
                        </div>
                        <div
                          className={
                            isLow
                              ? 'font-semibold text-rose-700 dark:text-rose-400'
                              : 'font-medium text-emerald-700 dark:text-emerald-400'
                          }
                        >
                          Avail: {available}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-[#586070] dark:text-slate-400">
                        {item.reorderLevel} {item.unit}
                      </td>
                      <td
                        className="py-3.5 px-5 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setAdjustError(null);
                              setSelectedItem(item);
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 hover:bg-[#FAF8F4] dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Movements
                          </button>
                          {canAdjust && (
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              aria-label={`Edit ${item.name}`}
                              className="p-1.5 rounded-lg text-[#586070] dark:text-slate-400 hover:text-[#9B4D17] dark:hover:text-amber-400 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </AdminGlassPanel>
      )}

      {/* Stock Item Detail & Atomic Movement Slide-Over */}
      <AdminSlideOver
        open={Boolean(selectedItem)}
        title={selectedItem ? `${selectedItem.sku} — ${selectedItem.name}` : 'Inventory Item'}
        subtitle={selectedItem ? CATEGORY_LABELS[selectedItem.category] : undefined}
        onClose={() => setSelectedItem(null)}
      >
        {selectedItem && (
          <div className="space-y-6">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700">
                <p className="text-[11px] text-[#586070] dark:text-slate-400">On Hand</p>
                <p className="font-mono text-lg font-semibold text-[#202735] dark:text-slate-100 tabular-nums">
                  {selectedItem.quantityOnHand} {selectedItem.unit}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700">
                <p className="text-[11px] text-[#586070] dark:text-slate-400">Reserved</p>
                <p className="font-mono text-lg font-semibold text-[#9B4D17] dark:text-amber-400 tabular-nums">
                  {selectedItem.reservedQuantity} {selectedItem.unit}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#FAF8F4] dark:bg-slate-800/70 border border-[#E9E0D3] dark:border-slate-700">
                <p className="text-[11px] text-[#586070] dark:text-slate-400">Unit Cost</p>
                <p className="font-mono text-lg font-semibold text-[#202735] dark:text-slate-100 tabular-nums">
                  {formatInr(selectedItem.unitCostInr)}
                </p>
              </div>
            </div>

            {canAdjust && (
              <form
                onSubmit={handleStockAdjustment}
                className="p-4 rounded-xl border border-[#D9CBB8] dark:border-slate-700 bg-white/80 dark:bg-slate-800/40 space-y-3"
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9B4D17] dark:text-amber-400 flex items-center gap-1.5">
                  <ArrowDownUp className="w-3.5 h-3.5" />
                  <span>Record Atomic Stock Movement</span>
                </h3>

                {adjustError && (
                  <div className="p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-700 dark:text-rose-300">
                    {adjustError}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Movement Type
                    </label>
                    <select
                      value={moveType}
                      onChange={(e) =>
                        setMoveType(e.target.value as AdjustAdminInventoryStockInput['type'])
                      }
                      className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    >
                      <option value="inward">Inward Receipt (+ Stock)</option>
                      <option value="outward">Workshop Issue (- Stock)</option>
                      <option value="reserve">Reserve for Order</option>
                      <option value="release">Release Reservation</option>
                      <option value="adjustment">Audit Count (Set Exact On-Hand)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                      Quantity ({selectedItem.unit}) *
                    </label>
                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      required
                      value={moveQty}
                      onChange={(e) => setMoveQty(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={moveRef}
                    onChange={(e) => setMoveRef(e.target.value)}
                    placeholder="Order / PO / Job Card Ref (optional)"
                    className="px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                  />
                  <input
                    type="text"
                    value={moveNote}
                    onChange={(e) => setMoveNote(e.target.value)}
                    placeholder="Movement remark..."
                    className="px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={adjusting}
                    className="px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
                  >
                    {adjusting ? 'Updating...' : 'Apply Movement'}
                  </button>
                </div>
              </form>
            )}

            {/* Movement Log */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#586070] dark:text-slate-400 mb-2">
                Recent Stock Movements
              </h3>
              {selectedItem.recentMovements.length === 0 ? (
                <p className="text-xs text-[#586070] dark:text-slate-400">
                  No stock movements recorded yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedItem.recentMovements.map((mv) => (
                    <div
                      key={mv.id}
                      className="flex items-start gap-2.5 text-xs pb-2 border-b border-[#EFE8DC] dark:border-slate-800 last:border-0"
                    >
                      <Clock className="w-3.5 h-3.5 text-[#9B4D17] dark:text-amber-400 mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-[#202735] dark:text-slate-200">
                          {formatStatusLabel(mv.type)} ({mv.delta >= 0 ? `+${mv.delta}` : mv.delta}{' '}
                          {selectedItem.unit}) → Balance: {mv.resultingQuantity}
                        </p>
                        <p className="text-[#586070] dark:text-slate-400">
                          {mv.note}
                          {mv.reference ? ` · Ref: ${mv.reference}` : ''}
                        </p>
                        <p className="text-[11px] text-[#586070] dark:text-slate-500">
                          {mv.actorEmail} · {formatDateTime(mv.createdAtIso)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </AdminSlideOver>

      {/* Add / Edit Item Modal */}
      <AdminModal
        open={modalOpen}
        title={editingItem ? `Edit ${editingItem.sku}` : 'Add Workshop Stock Item'}
        subtitle="Track components, raw materials, upholstery, or finished furniture stock."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                SKU Code *
              </label>
              <input
                type="text"
                required
                value={formState.sku}
                onChange={(e) => setFormState((s) => ({ ...s, sku: e.target.value }))}
                placeholder="HYD-PUMP-HD01"
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono uppercase bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Category
              </label>
              <select
                value={formState.category}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, category: e.target.value as InventoryCategory }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              >
                {(Object.keys(CATEGORY_LABELS) as InventoryCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Item Name *
              </label>
              <input
                type="text"
                required
                value={formState.name}
                onChange={(e) => setFormState((s) => ({ ...s, name: e.target.value }))}
                placeholder="Heavy-Duty Salon Hydraulic Pump (200kg)"
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Quantity On Hand
              </label>
              <input
                type="number"
                min={0}
                step="any"
                value={formState.quantityOnHand}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, quantityOnHand: Number(e.target.value) || 0 }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Unit (pcs / rolls / mtr / kg)
              </label>
              <input
                type="text"
                value={formState.unit}
                onChange={(e) => setFormState((s) => ({ ...s, unit: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Reorder Threshold
              </label>
              <input
                type="number"
                min={0}
                value={formState.reorderLevel}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, reorderLevel: Number(e.target.value) || 0 }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Unit Cost (INR)
              </label>
              <input
                type="number"
                min={0}
                step={10}
                value={formState.unitCostInr}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, unitCostInr: Number(e.target.value) || 0 }))
                }
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Preferred Supplier
              </label>
              <input
                type="text"
                value={formState.supplierName || ''}
                onChange={(e) => setFormState((s) => ({ ...s, supplierName: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#202735] dark:text-slate-200 mb-1">
                Workshop Rack / Store Location
              </label>
              <input
                type="text"
                value={formState.location || ''}
                onChange={(e) => setFormState((s) => ({ ...s, location: e.target.value }))}
                placeholder="Bay B · Hardware Store"
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-white dark:bg-slate-800 border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E9E0D3] dark:border-slate-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-medium border border-[#D9CBB8] dark:border-slate-700 text-[#202735] dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingItem}
              className="px-4 py-2 rounded-xl text-xs font-medium bg-[#202735] dark:bg-amber-600 text-white hover:bg-[#2E3647] dark:hover:bg-amber-500 disabled:opacity-60 cursor-pointer"
            >
              {savingItem ? 'Saving...' : editingItem ? 'Save Changes' : 'Add Stock Item'}
            </button>
          </div>
        </form>
      </AdminModal>
    </div>
  );
}
