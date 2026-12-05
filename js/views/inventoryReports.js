import { supabase } from '../supabaseClient.js';
import { globalState } from '../state.js';
import { renderDataTable } from '../components/DataTable.js';
import { Toast } from '../components/Toast.js';
import { listToolbar, pager, esc, qtyFmt, money, dayStartISO, dayEndISO } from '../components/DocPage.js';

export async function mount(container, routeKey) {
  const currency = globalState.preferences?.currency || 'KES';
  // the Inventory History Report menu entry opens the movement log; the others open Valuation
  let activeTab = routeKey === 'inventory-history-report' ? 'movements' : 'valuation'; // 'valuation' | 'reorder' | 'movements'
  let movementsToolbar = null;
  let unsubs = [];

  container.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px; flex-wrap:wrap; gap:12px;">
      <div style="display:flex; align-items:center; gap:12px;">
        <h3 style="margin:0; font-size:1.25rem; font-weight:600;">Inventory Reports & Analytics</h3>
      </div>
      <div>
        <button class="btn btn-outline" id="btn-export-inv-report">
          <i data-lucide="download" style="width:16px; height:16px; margin-right:6px;"></i> Print / Export Report
        </button>
      </div>
    </div>

    <!-- Navigation Tabs -->
    <div style="display:flex; gap:8px; border-bottom:1px solid var(--border-subtle); margin-bottom:20px; overflow-x:auto;">
      <button class="date-chip active" data-report-tab="valuation">Valuation Summary</button>
      <button class="date-chip" data-report-tab="reorder">Low Stock Alerts</button>
      <button class="date-chip" data-report-tab="movements">Stock Movement Log</button>
    </div>

    <!-- Summary KPI Cards -->
    <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:16px; margin-bottom:20px;">
      <div class="stat-card" style="padding:16px; background:var(--bg-surface); border:1px solid var(--border-subtle); border-radius:8px;">
        <span style="font-size:0.75rem; color:var(--text-muted); display:block; margin-bottom:4px;">Total Retail Value</span>
        <strong id="kpi-total-retail" style="font-size:1.25rem; color:var(--teal-600);">0 ${currency}</strong>
      </div>
      <div class="stat-card" style="padding:16px; background:var(--bg-surface); border:1px solid var(--border-subtle); border-radius:8px;">
        <span style="font-size:0.75rem; color:var(--text-muted); display:block; margin-bottom:4px;">Total Asset Cost</span>
        <strong id="kpi-total-cost" style="font-size:1.25rem;">0 ${currency}</strong>
      </div>
      <div class="stat-card" style="padding:16px; background:var(--bg-surface); border:1px solid var(--border-subtle); border-radius:8px;">
        <span style="font-size:0.75rem; color:var(--text-muted); display:block; margin-bottom:4px;">Projected Margin</span>
        <strong id="kpi-total-margin" style="font-size:1.25rem; color:#10b981;">0 ${currency}</strong>
      </div>
    </div>

    <div class="chart-box" style="padding:0; overflow-x:auto;">
      <div id="inventory-report-table-content"></div>
    </div>
  `;

  // Bind export button
  document.getElementById('btn-export-inv-report').onclick = () => window.print();

  // Bind tab switching
  container.querySelectorAll('[data-report-tab]').forEach((btn) => {
    btn.onclick = () => {
      container.querySelectorAll('[data-report-tab]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.dataset.reportTab;
      loadActiveReportTab();
    };
  });

  async function loadActiveReportTab() {
    const tableArea = document.getElementById('inventory-report-table-content');
    if (!tableArea) return;

    tableArea.innerHTML = `<p style="padding:24px; color:var(--text-muted);">Calculating ${activeTab} data...</p>`;

    if (activeTab === 'valuation') {
      await renderValuationReport(tableArea);
    } else if (activeTab === 'reorder') {
      await renderReorderReport(tableArea);
    } else if (activeTab === 'movements') {
      await renderMovementsReport(tableArea);
    }

    if (window.lucide) window.lucide.createIcons({ root: container });
  }

  // =========================================================================
  // 1. Valuation Report
  // =========================================================================
  async function renderValuationReport(target) {
    let query = supabase
      .from('inventory')
      .select('quantity_on_hand, min_stock_level, products(id, name, barcode, retail_price, cost_price, categories(name))')
      .eq('shop_id', globalState.activeShopId);

    const { data: items, error } = await query;
    if (error) {
      target.innerHTML = `<p style="padding:20px; color:var(--color-danger);">${error.message}</p>`;
      return;
    }

    let grandRetail = 0;
    let grandCost = 0;

    const reportData = (items || []).map((i) => {
      const qty = Number(i.quantity_on_hand || 0);
      const retailPrice = Number(i.products?.retail_price || 0);
      const costPrice = Number(i.products?.cost_price || 0);

      const totalRetail = qty * retailPrice;
      const totalCost = qty * costPrice;

      grandRetail += totalRetail;
      grandCost += totalCost;

      return {
        product_name: i.products?.name || 'Item',
        category: i.products?.categories?.name || 'General',
        qty: qty,
        retail_price: retailPrice,
        cost_price: costPrice,
        total_retail: totalRetail,
        total_cost: totalCost,
        potential_profit: totalRetail - totalCost,
      };
    });

    // Update KPI Header Cards
    const kpiRetail = document.getElementById('kpi-total-retail');
    const kpiCost = document.getElementById('kpi-total-cost');
    const kpiMargin = document.getElementById('kpi-total-margin');

    if (kpiRetail) kpiRetail.textContent = `${grandRetail.toLocaleString()} ${currency}`;
    if (kpiCost) kpiCost.textContent = `${grandCost.toLocaleString()} ${currency}`;
    if (kpiMargin) kpiMargin.textContent = `${(grandRetail - grandCost).toLocaleString()} ${currency}`;

    renderDataTable({
      targetId: 'inventory-report-table-content',
      columns: [
        { label: 'Product Name', key: 'product_name', render: (val) => `<strong>${val}</strong>` },
        { label: 'Category', key: 'category' },
        { label: 'Stock On Hand', key: 'qty', render: (q) => `<strong>${q}</strong>` },
        { label: 'Unit Retail Price', key: 'retail_price', render: (v) => `${v.toLocaleString()} ${currency}` },
        { label: 'Unit Cost Price', key: 'cost_price', render: (v) => `${v.toLocaleString()} ${currency}` },
        { label: 'Total Asset Cost', key: 'total_cost', render: (v) => `<strong>${v.toLocaleString()} ${currency}</strong>` },
        { label: 'Total Sales Value', key: 'total_retail', render: (v) => `<strong style="color:var(--teal-600);">${v.toLocaleString()} ${currency}</strong>` },
      ],
      data: reportData,
    });
  }

  // =========================================================================
  // 2. Low Stock Alerts & Reorder Report
  // =========================================================================
  async function renderReorderReport(target) {
    let query = supabase
      .from('inventory')
      .select('quantity_on_hand, min_stock_level, products(name, barcode, cost_price, suppliers(name))')
      .eq('shop_id', globalState.activeShopId);

    const { data: items, error } = await query;
    if (error) {
      target.innerHTML = `<p style="padding:20px; color:var(--color-danger);">${error.message}</p>`;
      return;
    }

    const reorderData = (items || [])
      .filter((i) => Number(i.quantity_on_hand || 0) <= Number(i.min_stock_level || 5))
      .map((i) => {
        const qty = Number(i.quantity_on_hand || 0);
        const minLevel = Number(i.min_stock_level || 5);
        const reorderQty = Math.max(10, minLevel * 2 - qty);

        return {
          product_name: i.products?.name || 'Item',
          supplier: i.products?.suppliers?.name || 'General Supplier',
          qty: qty,
          min_level: minLevel,
          suggested_reorder: reorderQty,
          est_reorder_cost: reorderQty * Number(i.products?.cost_price || 0),
        };
      });

    renderDataTable({
      targetId: 'inventory-report-table-content',
      columns: [
        { label: 'Low Stock Item', key: 'product_name', render: (val) => `<strong>${val}</strong>` },
        { label: 'Supplier', key: 'supplier' },
        { 
          label: 'Current Stock', 
          key: 'qty', 
          render: (q) => `<span class="badge text-danger" style="font-weight:bold;">${q} units</span>` 
        },
        { label: 'Threshold Level', key: 'min_level', render: (m) => `${m} units` },
        { label: 'Suggested Order Qty', key: 'suggested_reorder', render: (r) => `<strong style="color:var(--teal-600);">+${r} units</strong>` },
        { label: 'Est. Order Cost', key: 'est_reorder_cost', render: (c) => `<strong>${c.toLocaleString()} ${currency}</strong>` },
      ],
      data: reorderData,
    });
  }

  // =========================================================================
  // 3. Stock Movement Logs
  // =========================================================================
  const MOVE_TYPES = {
    sale: 'Sale', purchase: 'Goods received (GRN)', purchase_cancel: 'GRN cancelled',
    purchase_return: 'Returned to supplier', purchase_return_cancel: 'Return cancelled',
    adjustment_addition: 'Adjustment: addition', adjustment_deduction: 'Adjustment: deduction',
    adjustment_damage: 'Adjustment: damage', adjustment_loss: 'Adjustment: loss / theft',
    transfer_out: 'Transfer sent', transfer_in: 'Transfer received', transfer_shortfall_return: 'Transfer shortfall returned',
    transfer_cancel_return: 'Transfer cancelled (returned)', count_adjustment: 'Stock count',
  };
  // older rows written before the ledger was introduced use other names / unsigned numbers
  const LEGACY = { GRN: 'Goods received (old)', SA_DAMAGE: 'Damage (old)', SA_LOSS: 'Loss (old)', SA_ADDITION: 'Addition (old)', SA_DEDUCTION: 'Deduction (old)', SA_COUNT: 'Count (old)' };
  const signed = (r) => (['SA_DAMAGE', 'SA_LOSS', 'SA_DEDUCTION'].includes(r.transaction_type) ? -Math.abs(Number(r.quantity)) : Number(r.quantity));

  async function renderMovementsReport(target) {
    if (movementsToolbar) { movementsToolbar.destroy(); movementsToolbar = null; }
    const shop = globalState.activeShopId;
    target.innerHTML = `<div id="mv-toolbar"></div><div style="overflow-x:auto;"><div id="mv-table"></div></div><div id="mv-pager"></div>`;
    let page = 0;
    const PAGE = 50;
    movementsToolbar = listToolbar(target.querySelector('#mv-toolbar'), {
      searchPlaceholder: 'Product name',
      selects: [{ key: 'type', label: 'Movement', options: [['', 'All movements'], ...Object.entries(MOVE_TYPES)] }],
      onChange: () => { page = 0; load(); },
    });

    async function load() {
      const f = movementsToolbar.getValues();
      const tableEl = target.querySelector('#mv-table');
      tableEl.innerHTML = `<p style="padding:24px; color:var(--text-muted);">Loading...</p>`;
      let ids = null;
      if (f.search) {
        const t = f.search.replace(/[%,()*]/g, ' ').trim();
        const { data: ps } = await supabase.from('products').select('id').eq('shop_id', shop).ilike('name', `%${t}%`).limit(300);
        ids = (ps || []).map((p) => p.id);
      }
      let q = supabase.from('inventory_transactions').select('*', { count: 'exact' }).eq('shop_id', shop).order('created_at', { ascending: false });
      if (ids) q = q.in('product_id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000']);
      if (f.type) q = q.eq('transaction_type', f.type);
      if (f.from) q = q.gte('created_at', dayStartISO(f.from));
      if (f.to) q = q.lte('created_at', dayEndISO(f.to));
      q = q.range(page * PAGE, page * PAGE + PAGE - 1);
      const { data: rows, count, error } = await q;
      if (error) { tableEl.innerHTML = `<p style="padding:20px; color:var(--color-danger);">${esc(error.message)}</p>`; return; }

      const pIds = [...new Set((rows || []).map((r) => r.product_id))];
      const uIds = [...new Set((rows || []).map((r) => r.created_by).filter(Boolean))];
      const [{ data: prods }, { data: users }] = await Promise.all([
        pIds.length ? supabase.from('products').select('id, name').in('id', pIds) : { data: [] },
        uIds.length ? supabase.from('profiles').select('id, full_name').in('id', uIds) : { data: [] },
      ]);
      const pName = new Map((prods || []).map((p) => [p.id, p.name]));
      const uName = new Map((users || []).map((u) => [u.id, u.full_name]));

      renderDataTable({
        targetId: 'mv-table',
        showDefaultAction: false,
        columns: [
          { label: 'Date', key: 'created_at', render: (d) => new Date(d).toLocaleString() },
          { label: 'Product', key: 'product_id', render: (pid) => `<strong>${esc(pName.get(pid) || 'Product')}</strong>` },
          { label: 'Movement', key: 'transaction_type', render: (t) => esc(MOVE_TYPES[t] || LEGACY[t] || t || '-') },
          { label: 'Change', key: 'quantity', align: 'right', render: (_, r) => { const v = signed(r); return `<strong style="color:${v >= 0 ? 'var(--teal-600)' : 'var(--color-danger)'};">${v > 0 ? '+' : ''}${qtyFmt(v)}</strong>`; } },
          { label: 'Stock after', key: 'balance_after', align: 'right', render: (b) => (b == null ? '-' : qtyFmt(b)) },
          { label: 'Document', key: 'reference', render: (r) => esc(r || '-') },
          { label: 'By', key: 'created_by', render: (u) => esc(uName.get(u) || '-') },
        ],
        data: rows || [],
      });
      pager(target.querySelector('#mv-pager'), { page, pageSize: PAGE, total: count || 0, onPage: (p) => { page = p; load(); } });
    }
    await load();
  }

  container.querySelectorAll('[data-report-tab]').forEach((b) => b.classList.toggle('active', b.dataset.reportTab === activeTab));
  await loadActiveReportTab();

  return () => {
    unsubs.forEach((unsub) => unsub && unsub());
    if (movementsToolbar) movementsToolbar.destroy();
  };
}