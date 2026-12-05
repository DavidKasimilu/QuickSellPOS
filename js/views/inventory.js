import { supabase } from '../supabaseClient.js';
import { globalState } from '../state.js';
import { Modal } from '../components/Modal.js';
import { renderDataTable } from '../components/DataTable.js';
import { Toast } from '../components/Toast.js';
import { scoped } from '../tenant.js';

export async function mount(container) {
  const currency = globalState.preferences.currency || 'KES';
  let activeTab = 'stock'; // 'stock' | 'valuation' | 'expiry' | 'audits' | 'assemblies' | 'po' | 'grn' | 'prn'
  let unsubs = [];

  container.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:16px;">
      <div>
        <span class="live-indicator" style="font-size:0.75rem; color:var(--teal-600); display:inline-flex; align-items:center; gap:4px;">
          <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--teal-600);"></span>
          Live Inventory Engine Active
        </span>
      </div>
      <div id="inv-action-container"></div>
    </div>

    <!-- Submenu Navigation Tabs -->
    <div style="display:flex; gap:8px; border-bottom:1px solid var(--border-subtle); margin-bottom:20px; overflow-x:auto;">
      <button class="date-chip active" data-inv-tab="stock">Available Stock</button>
      <button class="date-chip" data-inv-tab="valuation">Inventory Valuation</button>
      <button class="date-chip" data-inv-tab="expiry">Expiry Tracking</button>
      <button class="date-chip" data-inv-tab="assemblies">Recipe / BOM Assemblies</button>
    </div>

    <div class="chart-box" style="padding:0;">
      <div id="inv-table-content"></div>
    </div>
  `;

  // Bind tab switching
  container.querySelectorAll('[data-inv-tab]').forEach((btn) => {
    btn.onclick = () => {
      container.querySelectorAll('[data-inv-tab]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.dataset.invTab;
      loadActiveTab();
    };
  });

  // Reactive listener for live updates
  unsubs.push(
    globalState.subscribeKey('inventory', () => {
      if (activeTab === 'stock' || activeTab === 'valuation') {
        loadActiveTab();
      }
    })
  );

  async function loadActiveTab() {
    const actionArea = document.getElementById('inv-action-container');
    const tableArea = document.getElementById('inv-table-content');
    if (!actionArea || !tableArea) return;

    tableArea.innerHTML = `<p style="padding:24px; color:var(--text-muted);">Fetching ${activeTab} records...</p>`;

    switch (activeTab) {
      case 'stock':
        actionArea.innerHTML = `
          <button class="btn btn-outline" id="btn-quick-adjust">
            <i data-lucide="sliders" style="width:16px; height:16px; margin-right:6px;"></i> Stock Adjustment
          </button>
        `;
        document.getElementById('btn-quick-adjust').onclick = () => { window.location.hash = '#stock-adjustments?view=new'; };
        await renderStockTable(tableArea);
        break;

      case 'valuation':
        actionArea.innerHTML = `
          <button class="btn btn-outline" id="btn-export-val">
            <i data-lucide="printer" style="width:16px; height:16px; margin-right:6px;"></i> Print Valuation
          </button>
        `;
        document.getElementById('btn-export-val').onclick = () => window.print();
        await renderValuationReport(tableArea);
        break;

      case 'expiry':
        actionArea.innerHTML = `
          <button class="btn btn-teal-primary" id="btn-log-batch">
            <i data-lucide="calendar-plus" style="width:16px; height:16px; margin-right:6px;"></i> Register Perishable Batch
          </button>
        `;
        document.getElementById('btn-log-batch').onclick = () => openBatchModal();
        await renderExpiryTrackingTable(tableArea);
        break;

      case 'assemblies':
        actionArea.innerHTML = `
          <button class="btn btn-teal-primary" id="btn-new-recipe">
            <i data-lucide="layers" style="width:16px; height:16px; margin-right:6px;"></i> Configure Recipe (BOM)
          </button>
        `;
        document.getElementById('btn-new-recipe').onclick = () => openRecipeBuilderModal();
        await renderBOMTable(tableArea);
        break;

    }

    if (window.lucide) window.lucide.createIcons({ root: container });
  }

  // =========================================================================
  // 1. Available Stock Table
  // =========================================================================
  async function renderStockTable(target) {
    let query = supabase
      .from('inventory')
      .select('*, products(id, name, sku, barcode, retail_price, cost_price)')
      .order('quantity_on_hand');
    
    query = scoped(query);

    const { data, error } = await query;
    if (error) {
      target.innerHTML = `<p style="padding:20px; color:var(--color-danger);">${error.message}</p>`;
      return;
    }

    renderDataTable({
      targetId: 'inv-table-content',
      columns: [
        { label: 'Item Name', key: 'products', render: (p) => `<strong>${p?.name || 'Item'}</strong>` },
        { label: 'SKU / Code', key: 'products', render: (p) => `<code>${p?.sku || p?.barcode || '-'}</code>` },
        {
          label: 'Quantity On Hand',
          key: 'quantity_on_hand',
          render: (qty, row) => {
            const isLow = Number(qty) <= Number(row.min_stock_level);
            return `<span style="font-weight:700; color:${isLow ? 'var(--color-danger)' : 'var(--text-main)'};">
              ${Number(qty).toLocaleString()} ${isLow ? '(Low)' : ''}
            </span>`;
          },
        },
        { label: 'Reorder Level', key: 'min_stock_level', render: (m) => Number(m || 0).toLocaleString() },
        { label: 'Unit Cost', key: 'products', render: (p) => `${Number(p?.cost_price || 0).toLocaleString()} ${currency}` },
        { label: 'Retail Price', key: 'products', render: (p) => `${Number(p?.retail_price || 0).toLocaleString()} ${currency}` },
        { label: 'Last Updated', key: 'updated_at', render: (v) => new Date(v).toLocaleDateString() },
      ],
      data: data || [],
      actionLabel: 'Adjust',
      onAction: () => { window.location.hash = '#stock-adjustments?view=new'; },
    });
  }

  // =========================================================================
  // 2. Inventory Valuation (Exact Math Engine)
  // =========================================================================
  async function renderValuationReport(target) {
    let query = supabase.from('inventory').select('quantity_on_hand, products(id, name, sku, cost_price, retail_price)');
    query = scoped(query);

    const { data: items, error } = await query;
    if (error) {
      target.innerHTML = `<p style="padding:20px; color:var(--color-danger);">${error.message}</p>`;
      return;
    }

    let totalCostVal = 0;
    let totalRetailVal = 0;

    const rows = (items || []).map((item) => {
      const qty = Number(item.quantity_on_hand || 0);
      const cost = Number(item.products?.cost_price || 0);
      const retail = Number(item.products?.retail_price || 0);
      
      const costSub = Math.round((qty * cost) * 100) / 100;
      const retailSub = Math.round((qty * retail) * 100) / 100;
      const margin = Math.round((retailSub - costSub) * 100) / 100;
      const marginPct = retailSub > 0 ? Math.round(((retailSub - costSub) / retailSub) * 100) : 0;

      totalCostVal += costSub;
      totalRetailVal += retailSub;

      return {
        id: item.products?.id,
        name: item.products?.name,
        sku: item.products?.sku || '-',
        qty,
        cost,
        retail,
        costSub,
        retailSub,
        margin,
        marginPct,
      };
    });

    const netPotentialProfit = totalRetailVal - totalCostVal;
    const overallMarginPct = totalRetailVal > 0 ? Math.round((netPotentialProfit / totalRetailVal) * 100) : 0;

    target.innerHTML = `
      <div style="padding:20px; border-bottom:1px solid var(--border-subtle); display:flex; gap:20px; flex-wrap:wrap; background:var(--bg-canvas);">
        <div class="kpi-card" style="flex:1; min-width:200px;">
          <div class="kpi-label">Cost Valuation (Asset Basis)</div>
          <div class="kpi-value">${totalCostVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}</div>
          <span class="kpi-meta">Capital locked in stock</span>
        </div>
        <div class="kpi-card" style="flex:1; min-width:200px;">
          <div class="kpi-label">Retail Valuation (Projected)</div>
          <div class="kpi-value" style="color:var(--teal-600);">${totalRetailVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}</div>
          <span class="kpi-meta">Expected revenue if sold</span>
        </div>
        <div class="kpi-card" style="flex:1; min-width:200px;">
          <div class="kpi-label">Projected Gross Profit</div>
          <div class="kpi-value text-accent-bold">${netPotentialProfit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}</div>
          <span class="kpi-meta">Estimated margin: ${overallMarginPct}%</span>
        </div>
      </div>
      <div id="valuation-table-container"></div>
    `;

    renderDataTable({
      targetId: 'valuation-table-container',
      showDefaultAction: false,
      columns: [
        { label: 'Item Name', key: 'name', render: (n) => `<strong>${n}</strong>` },
        { label: 'SKU', key: 'sku', render: (s) => `<code>${s}</code>` },
        { label: 'Stock Qty', key: 'qty', render: (q) => Number(q).toLocaleString() },
        { label: 'Unit Cost', key: 'cost', render: (c) => `${Number(c).toLocaleString()} ${currency}` },
        { label: 'Total Asset Cost', key: 'costSub', render: (v) => `${Number(v).toLocaleString()} ${currency}` },
        { label: 'Retail Price', key: 'retail', render: (r) => `${Number(r).toLocaleString()} ${currency}` },
        { label: 'Projected Total', key: 'retailSub', render: (v) => `<strong>${Number(v).toLocaleString()} ${currency}</strong>` },
        { 
          label: 'Potential Margin', 
          key: 'margin', 
          render: (m, r) => `<span style="color:var(--teal-600); font-weight:600;">+${Number(m).toLocaleString()} ${currency} (${r.marginPct}%)</span>` 
        },
      ],
      data: rows,
    });
  }

  // =========================================================================
  // 3. Perishable Batch Tracking
  // =========================================================================
  async function renderExpiryTrackingTable(target) {
    let query = supabase.from('inventory_batches').select('*, products(name), suppliers(name)').order('expiry_date');
    query = scoped(query);

    const { data: batches, error } = await query;
    if (error) {
      target.innerHTML = `<p style="padding:20px; color:var(--color-danger);">${error.message}</p>`;
      return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    renderDataTable({
      targetId: 'inv-table-content',
      showDefaultAction: false,
      columns: [
        { label: 'Product Name', key: 'products', render: (p) => `<strong>${p?.name || 'Batch'}</strong>` },
        { label: 'Batch #', key: 'batch_number', render: (b) => `<code>${b}</code>` },
        { label: 'Supplier', key: 'suppliers', render: (s) => s?.name || 'Direct Procurement' },
        { label: 'Received', key: 'quantity_received' },
        { label: 'Remaining', key: 'quantity_remaining', render: (r) => `<strong>${r}</strong>` },
        {
          label: 'Expiration Status',
          key: 'expiry_date',
          render: (exp) => {
            const expDate = new Date(exp);
            const daysLeft = Math.ceil((expDate - today) / (1000 * 60 * 60 * 24));

            if (daysLeft < 0) {
              return `<span class="badge" style="background:#fee2e2; color:#ef4444; border-color:#fca5a5;">EXPIRED (${Math.abs(daysLeft)}d ago)</span>`;
            } else if (daysLeft <= 7) {
              return `<span class="badge" style="background:#fef3c7; color:#d97706; border-color:#fcd34d;">URGENT: ${daysLeft}d left (${exp})</span>`;
            }
            return `<span class="badge badge-teal">${exp} (${daysLeft}d remaining)</span>`;
          },
        },
      ],
      data: batches || [],
    });
  }

  function openBatchModal() {
    let pQuery = supabase.from('products').select('id, name');
    let sQuery = supabase.from('suppliers').select('id, name');

    pQuery = scoped(pQuery);
    sQuery = scoped(sQuery);

    Promise.all([pQuery, sQuery]).then(([{ data: prods }, { data: supps }]) => {
      const prodOpts = (prods || []).map((p) => `<option value="${p.id}">${p.name}</option>`).join('');
      const suppOpts = `<option value="">-- Optional Supplier --</option>` + (supps || []).map((s) => `<option value="${s.id}">${s.name}</option>`).join('');

      Modal.open({
        title: 'Register Perishable Inventory Batch',
        content: `
          <form id="form-batch-save">
            <div class="form-group">
              <label>Target Product</label>
              <select name="product_id" required>${prodOpts}</select>
            </div>
            <div class="form-row" style="display:flex; gap:12px;">
              <div class="form-group" style="flex:1;">
                <label>Batch / Lot #</label>
                <input type="text" name="batch_number" required value="BATCH-${docStamp()}" />
              </div>
              <div class="form-group" style="flex:1;">
                <label>Quantity Received</label>
                <input type="number" step="1" min="1" name="quantity_received" value="10" required />
              </div>
            </div>
            <div class="form-row" style="display:flex; gap:12px;">
              <div class="form-group" style="flex:1;">
                <label>Perishable Expiry Date</label>
                <input type="date" name="expiry_date" required />
              </div>
              <div class="form-group" style="flex:1;">
                <label>Supplier Vendor</label>
                <select name="supplier_id">${suppOpts}</select>
              </div>
            </div>
            <button type="submit" class="btn btn-teal-primary btn-block">Log Batch</button>
          </form>
        `,
        onSubmit: async (fd) => {
          const qty = parseFloat(fd.quantity_received) || 0;
          const { error } = await supabase.from('inventory_batches').insert([{
            shop_id: globalState.activeShopId,
            product_id: fd.product_id,
            batch_number: fd.batch_number,
            quantity_received: qty,
            quantity_remaining: qty,
            expiry_date: fd.expiry_date,
            supplier_id: fd.supplier_id || null,
          }]);

          if (error) {
            Toast.error(error.message);
            return false;
          }
          Toast.success('Perishable batch logged.');
          await loadActiveTab();
        },
      });
    });
  }

  // =========================================================================
  // 5. Recipe / BOM Assemblies
  // =========================================================================
  async function renderBOMTable(target) {
    const { data: boms, error } = await supabase
      .from('product_assemblies')
      .select('*, parent:products!product_assemblies_parent_product_id_fkey(name), raw:products!product_assemblies_raw_material_id_fkey(name)');

    if (error) {
      target.innerHTML = `<p style="padding:20px; color:var(--color-danger);">${error.message}</p>`;
      return;
    }

    renderDataTable({
      targetId: 'inv-table-content',
      showDefaultAction: false,
      columns: [
        { label: 'Finished Product (Sold)', key: 'parent', render: (p) => `<strong>${p?.name || 'Item'}</strong>` },
        { label: 'Raw Ingredient to Deduct', key: 'raw', render: (r) => r?.name || 'Raw Material' },
        { label: 'Deduction per Sale', key: 'quantity_required', render: (q) => `<code>${q} units</code>` },
      ],
      data: boms || [],
    });
  }

  async function openRecipeBuilderModal() {
    let pQuery = supabase.from('products').select('id, name');
    pQuery = scoped(pQuery);

    const { data: prods } = await pQuery;
    if ((prods || []).length < 2) {
      Toast.error('At least 2 products are required to link recipes.');
      return;
    }

    const prodOpts = prods.map((p) => `<option value="${p.id}">${p.name}</option>`).join('');

    Modal.open({
      title: 'Recipe & Assembly Formulation (BOM)',
      content: `
        <form id="form-recipe-save">
          <div class="form-group">
            <label>Finished Product (Item Being Sold)</label>
            <select name="parent_product_id" required>${prodOpts}</select>
          </div>
          <div class="form-group">
            <label>Raw Ingredient to Deduct</label>
            <select name="raw_material_id" required>${prodOpts}</select>
          </div>
          <div class="form-group">
            <label>Deduction Quantity per Unit Sold</label>
            <input type="number" step="0.001" min="0.001" name="quantity_required" value="1.0" required />
          </div>
          <button type="submit" class="btn btn-teal-primary btn-block">Commit Recipe Link</button>
        </form>
      `,
      onSubmit: async (fd) => {
        if (fd.parent_product_id === fd.raw_material_id) {
          Toast.error('Parent item and raw material cannot be the same item.');
          return false;
        }

        const { error } = await supabase.from('product_assemblies').upsert([{
          parent_product_id: fd.parent_product_id,
          raw_material_id: fd.raw_material_id,
          quantity_required: parseFloat(fd.quantity_required),
        }], { onConflict: 'parent_product_id, raw_material_id' });

        if (error) {
          Toast.error(error.message);
          return false;
        }
        Toast.success('Recipe link established.');
        await loadActiveTab();
      },
    });
  }


  await loadActiveTab();

  return () => {
    unsubs.forEach((unsub) => unsub && unsub());
  };
}
// Collision-proof document number part: YYMMDD-HHMMSS + 2 random chars (e.g. 261203-1430557K)
function docStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${String(d.getFullYear()).slice(2)}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
}
