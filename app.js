(function () {
      'use strict';

      /* ----------------------------------------------------------------------
         1. PWA MANIFEST, DYNAMIC PNG ICONS & SERVICE WORKER SETUP
         ---------------------------------------------------------------------- */
      function generatePngIconDataUrl(size) {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        // Deep Navy Rounded Background
        const radius = size * 0.2;
        ctx.fillStyle = '#0a1128';
        ctx.beginPath();
        ctx.roundRect(0, 0, size, size, radius);
        ctx.fill();

        // Gold Border
        ctx.strokeStyle = '#d4af37';
        ctx.lineWidth = size * 0.04;
        ctx.stroke();

        // Emerald Green Spreadsheet Grid Accent
        const pad = size * 0.22;
        const inner = size - pad * 2;
        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.roundRect(pad, pad, inner, inner * 0.28, size * 0.04);
        ctx.fill();

        // Grid Lines
        ctx.strokeStyle = 'rgba(212, 175, 55, 0.55)';
        ctx.lineWidth = size * 0.02;
        ctx.strokeRect(pad, pad, inner, inner);
        ctx.beginPath();
        ctx.moveTo(pad + inner * 0.5, pad);
        ctx.lineTo(pad + inner * 0.5, pad + inner);
        ctx.moveTo(pad, pad + inner * 0.62);
        ctx.lineTo(pad + inner, pad + inner * 0.62);
        ctx.stroke();

        // Monogram "S"
        ctx.fillStyle = '#ffffff';
        ctx.font = `bold ${Math.round(size * 0.34)}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('S', size * 0.5, size * 0.66);

        return canvas.toDataURL('image/png');
      }

      const icon192Url = generatePngIconDataUrl(192);
      const icon512Url = generatePngIconDataUrl(512);

      // Attach runtime manifest blob so PWA works both standalone & on GitHub Pages
      const manifestObject = {
        name: 'Shankar Sheets',
        short_name: 'ShankarSheets',
        description: 'Premium Offline-First Spreadsheet & PWA',
        start_url: './index.html',
        scope: './',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0a1128',
        theme_color: '#0a1128',
        icons: [
          { src: './icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: './icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ]
      };

      // Register Service Worker with relative path for GitHub Pages compatibility
      if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
        window.addEventListener('load', () => {
          navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
            // Silently ignore if sw.js is not yet uploaded as separate file
          });
        });
      }

      let deferredInstallPrompt = null;
      const btnInstallPwa = document.getElementById('btn-install-pwa');

      function isRunningStandalone() {
        return (
          window.matchMedia('(display-mode: standalone)').matches ||
          window.navigator.standalone === true
        );
      }

      if (isRunningStandalone()) {
        btnInstallPwa.style.display = 'none';
      }

      window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        btnInstallPwa.style.display = 'inline-flex';
      });

      window.addEventListener('appinstalled', () => {
        deferredInstallPrompt = null;
        btnInstallPwa.style.display = 'none';
        showToast('🎉 Shankar Sheets installed on your device!');
      });

      btnInstallPwa.addEventListener('click', async () => {
        if (deferredInstallPrompt) {
          deferredInstallPrompt.prompt();
          const choice = await deferredInstallPrompt.userChoice;
          if (choice.outcome === 'accepted') {
            deferredInstallPrompt = null;
          }
        } else {
          const body = document.getElementById('install-help-body');
          if (isRunningStandalone()) {
            body.innerHTML = `<p style="margin:0;color:var(--accent-green);font-weight:600;">✅ Shankar Sheets is already installed and running in Standalone App mode!</p>`;
          } else {
            body.innerHTML = `
              <div style="font-size:13px; line-height:1.6; color:var(--text-primary);">
                <p style="margin-top:0;">To install <strong>Shankar Sheets</strong> on your Android phone:</p>
                <ol style="padding-left:20px; margin:8px 0;">
                  <li>Open this website in <strong>Google Chrome</strong> (make sure it is hosted on <code>https://...github.io/shankar-sheets/</code>).</li>
                  <li>Tap the <strong>three dots menu (⋮)</strong> in the top-right corner of Chrome.</li>
                  <li>Tap <strong>"Install app"</strong> or <strong>"Add to Home screen"</strong>.</li>
                  <li>Confirm by tapping <strong>Install</strong>. The app icon will appear on your home screen and work offline!</li>
                </ol>
              </div>
            `;
          }
          openModal('modal-install-help');
        }
      });

      /* ----------------------------------------------------------------------
         2. INDEXEDDB STORAGE LAYER
         ---------------------------------------------------------------------- */
      const DB_NAME = 'ShankarSheetsDB';
      const DB_VERSION = 1;
      const STORE_NAME = 'appState';

      function openDatabase() {
        return new Promise((resolve, reject) => {
          const req = indexedDB.open(DB_NAME, DB_VERSION);
          req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
              db.createObjectStore(STORE_NAME);
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      }

      async function saveStateToIndexedDB(stateObj) {
        try {
          const db = await openDatabase();
          return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            tx.objectStore(STORE_NAME).put(stateObj, 'root');
            tx.oncomplete = () => {
              updateSaveStatus('Saved offline');
              resolve();
            };
            tx.onerror = () => reject(tx.error);
          });
        } catch (err) {
          localStorage.setItem('shankar_sheets_fallback', JSON.stringify(stateObj));
          updateSaveStatus('Saved locally');
        }
      }

      async function loadStateFromIndexedDB() {
        try {
          const db = await openDatabase();
          return new Promise((resolve) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const req = tx.objectStore(STORE_NAME).get('root');
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
          });
        } catch (err) {
          const raw = localStorage.getItem('shankar_sheets_fallback');
          return raw ? JSON.parse(raw) : null;
        }
      }

      function updateSaveStatus(text) {
        const el = document.getElementById('save-status-text');
        const dot = document.getElementById('network-dot');
        if (!navigator.onLine) {
          el.textContent = 'Offline mode • Saved';
          dot.classList.add('offline');
        } else {
          el.textContent = text;
          dot.classList.remove('offline');
        }
      }

      window.addEventListener('online', () => updateSaveStatus('Online • Saved'));
      window.addEventListener('offline', () => updateSaveStatus('Offline mode • Saved'));

      /* ----------------------------------------------------------------------
         3. SPREADSHEET DATA MODEL & HELPERS
         ---------------------------------------------------------------------- */
      const DEFAULT_ROWS = 40;
      const DEFAULT_COLS = 16; // A to P

      function colIndexToLetter(index) {
        let letter = '';
        let temp = index;
        while (temp >= 0) {
          letter = String.fromCharCode((temp % 26) + 65) + letter;
          temp = Math.floor(temp / 26) - 1;
        }
        return letter;
      }

      function letterToColIndex(letters) {
        let col = 0;
        const upper = letters.toUpperCase();
        for (let i = 0; i < upper.length; i++) {
          col = col * 26 + (upper.charCodeAt(i) - 64);
        }
        return col - 1;
      }

      function parseCellRef(ref) {
        const match = /^([A-Z]+)(\d+)$/i.exec(ref.trim());
        if (!match) return null;
        return {
          col: letterToColIndex(match[1]),
          row: parseInt(match[2], 10) - 1
        };
      }

      function getCellKey(row, col) {
        return `${colIndexToLetter(col)}${row + 1}`;
      }

      function createBlankSheet(name = 'Sheet 1', rows = DEFAULT_ROWS, cols = DEFAULT_COLS) {
        return {
          id: 'sheet_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          name,
          rows,
          cols,
          colWidths: {},
          rowHeights: {},
          freezeTopRow: false,
          freezeFirstCol: false,
          cells: {} // key: "A1" -> { raw: string, style: { bold, italic, align, color, bg, format } }
        };
      }

      function createDefaultState() {
        const initialSheet = buildTemplateSheet('Daily Expenses', TEMPLATES[0]);
        const wb = {
          id: 'wb_' + Date.now(),
          name: 'My Business Ledger',
          activeSheetId: initialSheet.id,
          sheets: [initialSheet]
        };
        return {
          activeWorkbookId: wb.id,
          workbooks: [wb]
        };
      }

      /* ----------------------------------------------------------------------
         4. FORMULA EVALUATION ENGINE
         Supports: SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, PRODUCT, ROUND, IF
         Plus arithmetic (+, -, *, /, ^, parentheses) & ranges (A1:B10)
         ---------------------------------------------------------------------- */
      function expandRange(startRef, endRef) {
        const s = parseCellRef(startRef);
        const e = parseCellRef(endRef);
        if (!s || !e) return [];
        const r1 = Math.min(s.row, e.row);
        const r2 = Math.max(s.row, e.row);
        const c1 = Math.min(s.col, e.col);
        const c2 = Math.max(s.col, e.col);
        const keys = [];
        for (let r = r1; r <= r2; r++) {
          for (let c = c1; c <= c2; c++) {
            keys.push(getCellKey(r, c));
          }
        }
        return keys;
      }

      function evaluateCellValue(sheet, cellKey, visited = new Set()) {
        const cell = sheet.cells[cellKey];
        if (!cell || cell.raw === undefined || cell.raw === null || cell.raw === '') {
          return '';
        }

        const raw = String(cell.raw).trim();
        if (!raw.startsWith('=')) {
          if (!isNaN(raw) && raw !== '') return Number(raw);
          return raw;
        }

        if (visited.has(cellKey)) return '#REF!';
        const nextVisited = new Set(visited);
        nextVisited.add(cellKey);

        try {
          let expr = raw.slice(1).trim();

          // Handle IF(condition, trueVal, falseVal)
          expr = resolveIfFunctions(expr, sheet, nextVisited);

          // Handle Aggregate Functions: SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, PRODUCT, ROUND
          const funcRegex = /\b(SUM|AVERAGE|AVG|MIN|MAX|COUNT|COUNTA|PRODUCT|ROUND)\s*\(([^()]*)\)/gi;
          let safety = 0;
          while (funcRegex.test(expr) && safety < 25) {
            safety++;
            expr = expr.replace(funcRegex, (_, fnName, argsStr) => {
              const fn = fnName.toUpperCase();
              const args = splitFormulaArgs(argsStr);
              const values = [];

              args.forEach((arg) => {
                const trimmed = arg.trim();
                if (/^[A-Z]+\d+:[A-Z]+\d+$/i.test(trimmed)) {
                  const [a, b] = trimmed.split(':');
                  expandRange(a, b).forEach((k) => {
                    values.push(evaluateCellValue(sheet, k, nextVisited));
                  });
                } else if (/^[A-Z]+\d+$/i.test(trimmed)) {
                  values.push(evaluateCellValue(sheet, trimmed.toUpperCase(), nextVisited));
                } else if (trimmed !== '') {
                  const num = Number(trimmed);
                  values.push(isNaN(num) ? trimmed.replace(/^["']|["']$/g, '') : num);
                }
              });

              const nums = values
                .filter((v) => v !== '' && v !== null && typeof v !== 'boolean' && !isNaN(Number(v)))
                .map(Number);

              switch (fn) {
                case 'SUM':
                  return nums.reduce((a, b) => a + b, 0);
                case 'AVERAGE':
                case 'AVG':
                  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
                case 'MIN':
                  return nums.length ? Math.min(...nums) : 0;
                case 'MAX':
                  return nums.length ? Math.max(...nums) : 0;
                case 'COUNT':
                  return nums.length;
                case 'COUNTA':
                  return values.filter((v) => v !== '' && v !== null && v !== undefined).length;
                case 'PRODUCT':
                  return nums.length ? nums.reduce((a, b) => a * b, 1) : 0;
                case 'ROUND': {
                  const val = nums[0] || 0;
                  const digits = nums[1] !== undefined ? Math.round(nums[1]) : 0;
                  const factor = Math.pow(10, digits);
                  return Math.round(val * factor) / factor;
                }
                default:
                  return 0;
              }
            });
          }

          // Replace remaining standalone cell references like A1, B2 (outside quotes)
          expr = replaceCellRefsOutsideQuotes(expr, (ref) => {
            const val = evaluateCellValue(sheet, ref.toUpperCase(), nextVisited);
            if (val === '' || val === null) return 0;
            if (typeof val === 'string') return JSON.stringify(val);
            return val;
          });

          // Replace ^ with ** for exponentiation
          expr = expr.replace(/\^/g, '**');

          // Evaluate safe arithmetic/comparison expression
          // eslint-disable-next-line no-new-func
          const result = Function(`"use strict"; return (${expr});`)();
          if (typeof result === 'number' && !isFinite(result)) return '#DIV/0!';
          return result;
        } catch (e) {
          return '#ERROR!';
        }
      }

      function splitFormulaArgs(str) {
        const args = [];
        let current = '';
        let depth = 0;
        let inQuotes = false;
        let quoteChar = '';
        for (let i = 0; i < str.length; i++) {
          const ch = str[i];
          if ((ch === '"' || ch === "'") && str[i - 1] !== '\\') {
            if (!inQuotes) {
              inQuotes = true;
              quoteChar = ch;
            } else if (ch === quoteChar) {
              inQuotes = false;
            }
          }
          if (!inQuotes) {
            if (ch === '(') depth++;
            if (ch === ')') depth--;
            if (ch === ',' && depth === 0) {
              args.push(current);
              current = '';
              continue;
            }
          }
          current += ch;
        }
        if (current !== '') args.push(current);
        return args;
      }

      function replaceCellRefsOutsideQuotes(expr, replacer) {
        let out = '';
        let inQuotes = false;
        let quoteChar = '';
        let token = '';

        const flushToken = () => {
          if (!token) return;
          if (/^[A-Z]+\d+$/i.test(token)) {
            out += replacer(token);
          } else {
            out += token;
          }
          token = '';
        };

        for (let i = 0; i < expr.length; i++) {
          const ch = expr[i];
          if ((ch === '"' || ch === "'") && expr[i - 1] !== '\\') {
            flushToken();
            if (!inQuotes) {
              inQuotes = true;
              quoteChar = ch;
            } else if (ch === quoteChar) {
              inQuotes = false;
            }
            out += ch;
            continue;
          }
          if (inQuotes) {
            out += ch;
          } else if (/[A-Za-z0-9_]/.test(ch)) {
            token += ch;
          } else {
            flushToken();
            out += ch;
          }
        }
        flushToken();
        return out;
      }

      function resolveIfFunctions(expr, sheet, visited) {
        const ifStart = /\bIF\s*\(/i;
        let match;
        let guard = 0;
        while ((match = ifStart.exec(expr)) !== null && guard < 15) {
          guard++;
          const startIdx = match.index;
          let depth = 0;
          let endIdx = -1;
          for (let i = startIdx + match[0].length - 1; i < expr.length; i++) {
            if (expr[i] === '(') depth++;
            else if (expr[i] === ')') {
              depth--;
              if (depth === 0) {
                endIdx = i;
                break;
              }
            }
          }
          if (endIdx === -1) break;
          const inner = expr.slice(startIdx + match[0].length, endIdx);
          const args = splitFormulaArgs(inner);
          const condRaw = args[0] || 'false';
          const trueRaw = args[1] !== undefined ? args[1].trim() : '""';
          const falseRaw = args[2] !== undefined ? args[2].trim() : '""';

          // Convert single = to == in condition (e.g. A1="Yes" or B2=10)
          let condJs = condRaw.replace(/([^<>!=])=([^=])/g, '$1==$2');
          condJs = replaceCellRefsOutsideQuotes(condJs, (ref) => {
            const v = evaluateCellValue(sheet, ref.toUpperCase(), visited);
            return typeof v === 'string' ? JSON.stringify(v) : (v === '' ? 0 : v);
          });

          let condBool = false;
          try {
            // eslint-disable-next-line no-new-func
            condBool = Boolean(Function(`"use strict"; return (${condJs});`)());
          } catch (_) {
            condBool = false;
          }

          const chosen = condBool ? trueRaw : falseRaw;
          expr = expr.slice(0, startIdx) + `(${chosen})` + expr.slice(endIdx + 1);
        }
        return expr;
      }

      function formatDisplayValue(val, format) {
        if (val === '' || val === null || val === undefined) return '';
        if (typeof val === 'string' && val.startsWith('#')) return val;

        const num = Number(val);
        if (!isNaN(num) && val !== '' && typeof val !== 'boolean') {
          switch (format) {
            case 'number':
              return num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            case 'currency':
              return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            case 'percent':
              return (num * 100).toFixed(1) + '%';
            case 'date': {
              // If Excel serial or timestamp or string
              if (num > 20000 && num < 90000) {
                const d = new Date((num - 25569) * 86400 * 1000);
                return d.toLocaleDateString('en-GB');
              }
              return String(val);
            }
            default:
              return Number.isInteger(num) ? String(num) : String(Math.round(num * 10000) / 10000);
          }
        }
        return String(val);
      }

      /* ----------------------------------------------------------------------
         5. READY-MADE TEMPLATES (6 PROFESSIONAL TEMPLATES)
         ---------------------------------------------------------------------- */
      const TEMPLATES = [
        {
          id: 'daily_expenses',
          title: '💸 Daily Expenses',
          desc: 'Track daily spending with automatic total, average, and highest expense.',
          headers: ['Date', 'Category', 'Description', 'Payment Mode', 'Amount'],
          formats: ['date', 'general', 'general', 'general', 'currency'],
          rows: [
            ['26/11/2026', 'Groceries', 'Fresh vegetables & milk', 'UPI', '480'],
            ['26/11/2026', 'Transport', 'Auto & fuel', 'Cash', '250'],
            ['27/11/2026', 'Food', 'Lunch with team', 'UPI', '620'],
            ['28/11/2026', 'Utilities', 'Mobile recharge', 'Card', '399'],
            ['', '', '', 'TOTAL SPENT', '=SUM(E2:E5)'],
            ['', '', '', 'AVERAGE EXPENSE', '=AVERAGE(E2:E5)'],
            ['', '', '', 'HIGHEST SINGLE', '=MAX(E2:E5)']
          ]
        },
        {
          id: 'income_expenses',
          title: '📈 Income & Expenses',
          desc: 'Cashflow tracker calculating total income, total outflow, and net savings.',
          headers: ['Date', 'Particulars', 'Type', 'Income (₹)', 'Expense (₹)'],
          formats: ['date', 'general', 'general', 'currency', 'currency'],
          rows: [
            ['01/11/2026', 'Monthly Salary / Sales', 'Income', '45000', '0'],
            ['05/11/2026', 'House / Shop Rent', 'Expense', '0', '12000'],
            ['10/11/2026', 'Freelance Consulting', 'Income', '8500', '0'],
            ['15/11/2026', 'Electricity & Internet', 'Expense', '0', '2450'],
            ['', 'TOTALS', '', '=SUM(D2:D5)', '=SUM(E2:E5)'],
            ['', 'NET BALANCE', '', '=D6-E6', '=IF(D7>=0,"Profit / Surplus","Deficit")']
          ]
        },
        {
          id: 'shop_stock',
          title: '📦 Shop Stock Management',
          desc: 'Inventory levels, unit prices, total stock value & automatic Low Stock alerts.',
          headers: ['Item Code', 'Product Name', 'In Stock', 'Min Level', 'Unit Price', 'Stock Value', 'Alert'],
          formats: ['general', 'general', 'general', 'general', 'currency', 'currency', 'general'],
          rows: [
            ['ITM-01', 'Basmati Rice (25kg)', '18', '10', '1450', '=C2*E2', '=IF(C2<=D2,"REORDER","OK")'],
            ['ITM-02', 'Sunflower Oil (5L)', '6', '8', '680', '=C3*E3', '=IF(C3<=D3,"REORDER","OK")'],
            ['ITM-03', 'Toor Dal (1kg)', '32', '15', '155', '=C4*E4', '=IF(C4<=D4,"REORDER","OK")'],
            ['ITM-04', 'Sugar (5kg)', '5', '10', '225', '=C5*E5', '=IF(C5<=D5,"REORDER","OK")'],
            ['', 'TOTAL INVENTORY', '=SUM(C2:C5)', '', '', '=SUM(F2:F5)', '']
          ]
        },
        {
          id: 'customer_payments',
          title: '🤝 Customer Payment Records',
          desc: 'Track billed amounts, payments received, pending dues & status.',
          headers: ['Customer Name', 'Phone', 'Bill Amount', 'Paid Amount', 'Pending Due', 'Status'],
          formats: ['general', 'general', 'currency', 'currency', 'currency', 'general'],
          rows: [
            ['Ramesh Enterprises', '9876543210', '15000', '15000', '=C2-D2', '=IF(E2=0,"Paid","Pending")'],
            ['Suresh Traders', '9823456789', '22500', '12000', '=C3-D3', '=IF(E3=0,"Paid","Pending")'],
            ['Anita General Store', '9811223344', '8400', '0', '=C4-D4', '=IF(E4=0,"Paid","Pending")'],
            ['TOTAL SUMMARY', '', '=SUM(C2:C4)', '=SUM(D2:D4)', '=SUM(E2:E4)', '']
          ]
        },
        {
          id: 'attendance',
          title: '🗓️ Staff / Class Attendance',
          desc: 'Mark P (Present) or A (Absent) to auto-calculate total days & attendance %.',
          headers: ['Name', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Days Present', 'Attendance %'],
          formats: ['general', 'general', 'general', 'general', 'general', 'general', 'general', 'general', 'percent'],
          rows: [
            ['Rahul Sharma', '1', '1', '1', '1', '1', '1', '=SUM(B2:G2)', '=H2/6'],
            ['Priya Verma', '1', '1', '0', '1', '1', '1', '=SUM(B3:G3)', '=H3/6'],
            ['Amit Patel', '1', '0', '0', '1', '1', '0', '=SUM(B4:G4)', '=H4/6'],
            ['Neha Gupta', '1', '1', '1', '1', '1', '0', '=SUM(B5:G5)', '=H5/6']
          ]
        },
        {
          id: 'monthly_budget',
          title: '🏦 Monthly Budget Planner',
          desc: 'Compare Planned Budget vs Actual Spend and see remaining variance.',
          headers: ['Budget Category', 'Planned (₹)', 'Actual (₹)', 'Remaining (₹)', 'Budget Status'],
          formats: ['general', 'currency', 'currency', 'currency', 'general'],
          rows: [
            ['Housing & Rent', '15000', '15000', '=B2-C2', '=IF(D2<0,"Over Budget","Within Limit")'],
            ['Food & Groceries', '8000', '7250', '=B3-C3', '=IF(D3<0,"Over Budget","Within Limit")'],
            ['Transport & Fuel', '4000', '4600', '=B4-C4', '=IF(D4<0,"Over Budget","Within Limit")'],
            ['Savings & SIP', '10000', '10000', '=B5-C5', '=IF(D5<0,"Over Budget","Within Limit")'],
            ['TOTAL BUDGET', '=SUM(B2:B5)', '=SUM(C2:C5)', '=SUM(D2:D5)', '']
          ]
        }
      ];

      function buildTemplateSheet(sheetName, tpl) {
        const sheet = createBlankSheet(sheetName, 40, Math.max(12, tpl.headers.length + 4));
        sheet.freezeTopRow = true;

        // Style Header Row
        tpl.headers.forEach((h, cIdx) => {
          const key = getCellKey(0, cIdx);
          sheet.colWidths[cIdx] = cIdx === 0 ? 130 : 120;
          sheet.cells[key] = {
            raw: h,
            style: {
              bold: true,
              align: 'center',
              color: '#060b19',
              bg: '#d4af37',
              format: 'general'
            }
          };
        });

        // Populate Data Rows
        tpl.rows.forEach((rowArr, rOffset) => {
          const rIdx = rOffset + 1;
          const isSummaryRow = rOffset >= tpl.rows.length - 2 && rowArr.some((v) => String(v).includes('TOTAL') || String(v).includes('NET') || String(v).includes('AVERAGE') || String(v).includes('HIGHEST'));
          rowArr.forEach((val, cIdx) => {
            if (val === '') return;
            const key = getCellKey(rIdx, cIdx);
            sheet.cells[key] = {
              raw: val,
              style: {
                bold: isSummaryRow,
                align: cIdx === 0 ? 'left' : (tpl.formats[cIdx] === 'currency' || tpl.formats[cIdx] === 'percent' ? 'right' : 'center'),
                color: isSummaryRow ? '#10b981' : '#f1f5f9',
                bg: isSummaryRow ? '#111c3d' : '',
                format: tpl.formats[cIdx] || 'general'
              }
            };
          });
        });

        return sheet;
      }

      /* ----------------------------------------------------------------------
         6. APPLICATION STATE, UNDO/REDO & SELECTION MANAGEMENT
         ---------------------------------------------------------------------- */
      let appState = null;
      let selection = {
        startRow: 0,
        startCol: 0,
        endRow: 0,
        endCol: 0
      };
      let clipboardData = null; // { mode: 'copy'|'cut', cells: [...], rows, cols }
      let undoStack = [];
      let redoStack = [];
      let isEditingCell = false;

      function getActiveWorkbook() {
        return appState.workbooks.find((w) => w.id === appState.activeWorkbookId) || appState.workbooks[0];
      }

      function getActiveSheet() {
        const wb = getActiveWorkbook();
        return wb.sheets.find((s) => s.id === wb.activeSheetId) || wb.sheets[0];
      }

      function pushUndoSnapshot() {
        const sheet = getActiveSheet();
        undoStack.push(JSON.stringify(sheet));
        if (undoStack.length > 40) undoStack.shift();
        redoStack = [];
        updateUndoRedoButtons();
      }

      function updateUndoRedoButtons() {
        document.getElementById('btn-undo').disabled = undoStack.length === 0;
        document.getElementById('btn-redo').disabled = redoStack.length === 0;
      }

      function performUndo() {
        if (!undoStack.length) return;
        const wb = getActiveWorkbook();
        const currentSheet = getActiveSheet();
        redoStack.push(JSON.stringify(currentSheet));
        const restored = JSON.parse(undoStack.pop());
        const idx = wb.sheets.findIndex((s) => s.id === currentSheet.id);
        wb.sheets[idx] = restored;
        updateUndoRedoButtons();
        persistAndRender();
        showToast('Undid last action');
      }

      function performRedo() {
        if (!redoStack.length) return;
        const wb = getActiveWorkbook();
        const currentSheet = getActiveSheet();
        undoStack.push(JSON.stringify(currentSheet));
        const restored = JSON.parse(redoStack.pop());
        const idx = wb.sheets.findIndex((s) => s.id === currentSheet.id);
        wb.sheets[idx] = restored;
        updateUndoRedoButtons();
        persistAndRender();
        showToast('Redid action');
      }

      function persistAndRender() {
        saveStateToIndexedDB(appState);
        renderWorkbookDropdown();
        renderSheetTabs();
        renderGrid();
        updateFormulaBarAndToolbar();
      }

      /* ----------------------------------------------------------------------
         7. GRID RENDERING & RESIZING (TOUCH & MOUSE)
         ---------------------------------------------------------------------- */
      function renderWorkbookDropdown() {
        const select = document.getElementById('workbook-select');
        select.innerHTML = '';
        appState.workbooks.forEach((wb) => {
          const opt = document.createElement('option');
          opt.value = wb.id;
          opt.textContent = wb.name;
          if (wb.id === appState.activeWorkbookId) opt.selected = true;
          select.appendChild(opt);
        });
      }

      function renderSheetTabs() {
        const container = document.getElementById('sheet-tabs-container');
        const wb = getActiveWorkbook();
        container.innerHTML = '';

        wb.sheets.forEach((sheet) => {
          const tab = document.createElement('button');
          tab.className = 'sheet-tab' + (sheet.id === wb.activeSheetId ? ' active' : '');
          tab.innerHTML = `<span>${escapeHtml(sheet.name)}</span>` + (sheet.id === wb.activeSheetId ? ' <span style="font-size:10px;">▾</span>' : '');

          tab.addEventListener('click', () => {
            if (wb.activeSheetId === sheet.id) {
              // Open Sheet Options Modal when tapping active sheet
              document.getElementById('input-rename-sheet').value = sheet.name;
              openModal('modal-sheet-options');
            } else {
              wb.activeSheetId = sheet.id;
              selection = { startRow: 0, startCol: 0, endRow: 0, endCol: 0 };
              undoStack = [];
              redoStack = [];
              updateUndoRedoButtons();
              persistAndRender();
            }
          });

          container.appendChild(tab);
        });
      }

      function renderGrid() {
        const sheet = getActiveSheet();
        const thead = document.getElementById('sheet-thead');
        const tbody = document.getElementById('sheet-tbody');

        const minR = Math.min(selection.startRow, selection.endRow);
        const maxR = Math.max(selection.startRow, selection.endRow);
        const minC = Math.min(selection.startCol, selection.endCol);
        const maxC = Math.max(selection.startCol, selection.endCol);

        // Build Column Headers
        let headHtml = '<tr><th class="corner-header" id="corner-select-all" title="Select All"></th>';
        for (let c = 0; c < sheet.cols; c++) {
          const width = sheet.colWidths[c] || 105;
          const isSelectedCol = c >= minC && c <= maxC;
          headHtml += `
            <th class="col-header ${isSelectedCol ? 'active-header' : ''}" data-col="${c}" style="width:${width}px; min-width:${width}px;">
              ${colIndexToLetter(c)}
              <div class="col-resizer" data-resize-col="${c}"></div>
            </th>`;
        }
        headHtml += '</tr>';
        thead.innerHTML = headHtml;

        // Build Rows & Cells
        const frag = document.createDocumentFragment();
        for (let r = 0; r < sheet.rows; r++) {
          const tr = document.createElement('tr');
          const height = sheet.rowHeights[r] || 32;
          tr.style.height = height + 'px';
          if (sheet.freezeTopRow && r === 0) {
            tr.classList.add('frozen-row');
          }

          const isSelectedRow = r >= minR && r <= maxR;
          const th = document.createElement('th');
          th.className = 'row-header' + (isSelectedRow ? ' active-header' : '');
          th.dataset.row = r;
          th.innerHTML = `${r + 1}<div class="row-resizer" data-resize-row="${r}"></div>`;
          tr.appendChild(th);

          for (let c = 0; c < sheet.cols; c++) {
            const td = document.createElement('td');
            const key = getCellKey(r, c);
            const cellObj = sheet.cells[key];
            const style = (cellObj && cellObj.style) || {};

            td.className = 'grid-cell';
            td.dataset.row = r;
            td.dataset.col = c;
            td.dataset.key = key;

            if (sheet.freezeFirstCol && c === 0) {
              td.classList.add('frozen-col');
            }
            if (r >= minR && r <= maxR && c >= minC && c <= maxC) {
              td.classList.add('selected');
            }
            if (r === selection.startRow && c === selection.startCol) {
              td.classList.add('active-cell');
            }
            if (clipboardData && clipboardData.keys.includes(key)) {
              td.classList.add('copied-cell');
            }

            // Apply User Cell Styles
            if (style.bold) td.style.fontWeight = '700';
            if (style.italic) td.style.fontStyle = 'italic';
            if (style.align) td.style.textAlign = style.align;
            if (style.color) td.style.color = style.color;
            if (style.bg) td.style.backgroundColor = style.bg;

            // Evaluate & Format Display Value
            const evaluated = evaluateCellValue(sheet, key);
            const formatted = formatDisplayValue(evaluated, style.format);
            if (typeof formatted === 'string' && formatted.startsWith('#')) {
              td.classList.add('error-cell');
            }
            td.textContent = formatted;
            tr.appendChild(td);
          }
          frag.appendChild(tr);
        }

        tbody.innerHTML = '';
        tbody.appendChild(frag);
        updateQuickStats();
      }

      function updateFormulaBarAndToolbar() {
        const sheet = getActiveSheet();
        const activeKey = getCellKey(selection.startRow, selection.startCol);
        const rangeLabel =
          selection.startRow === selection.endRow && selection.startCol === selection.endCol
            ? activeKey
            : `${getCellKey(Math.min(selection.startRow, selection.endRow), Math.min(selection.startCol, selection.endCol))}:${getCellKey(Math.max(selection.startRow, selection.endRow), Math.max(selection.startCol, selection.endCol))}`;

        document.getElementById('active-cell-label').textContent = rangeLabel;

        const cell = sheet.cells[activeKey];
        document.getElementById('formula-input').value = cell ? cell.raw : '';

        const style = (cell && cell.style) || {};
        document.getElementById('btn-bold').classList.toggle('active', Boolean(style.bold));
        document.getElementById('btn-italic').classList.toggle('active', Boolean(style.italic));
        document.getElementById('btn-align-left').classList.toggle('active', style.align === 'left');
        document.getElementById('btn-align-center').classList.toggle('active', style.align === 'center');
        document.getElementById('btn-align-right').classList.toggle('active', style.align === 'right');
        document.getElementById('select-number-format').value = style.format || 'general';
        document.getElementById('btn-freeze-toggle').classList.toggle('active', sheet.freezeTopRow || sheet.freezeFirstCol);
      }

      function updateQuickStats() {
        const sheet = getActiveSheet();
        const minR = Math.min(selection.startRow, selection.endRow);
        const maxR = Math.max(selection.startRow, selection.endRow);
        const minC = Math.min(selection.startCol, selection.endCol);
        const maxC = Math.max(selection.startCol, selection.endCol);

        const nums = [];
        for (let r = minR; r <= maxR; r++) {
          for (let c = minC; c <= maxC; c++) {
            const val = evaluateCellValue(sheet, getCellKey(r, c));
            if (val !== '' && typeof val !== 'boolean' && !isNaN(Number(val))) {
              nums.push(Number(val));
            }
          }
        }

        const sum = nums.reduce((a, b) => a + b, 0);
        const avg = nums.length ? sum / nums.length : 0;
        const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-IN') : n.toFixed(2));
        document.getElementById('selection-stats').innerHTML = `
          <span>SUM: ${fmt(sum)}</span>
          <span>AVG: ${fmt(avg)}</span>
        `;
      }

      /* ----------------------------------------------------------------------
         8. CELL INTERACTION, INLINE EDITING & RESIZING EVENTS
         ---------------------------------------------------------------------- */
      const gridViewport = document.getElementById('grid-viewport');
      let isDraggingSelection = false;
      let lastTapTime = 0;
      let lastTapKey = '';

      gridViewport.addEventListener('pointerdown', (e) => {
        // Handle Column Resize
        const colResizer = e.target.closest('.col-resizer');
        if (colResizer) {
          e.stopPropagation();
          startColResize(e, parseInt(colResizer.dataset.resizeCol, 10));
          return;
        }

        // Handle Row Resize
        const rowResizer = e.target.closest('.row-resizer');
        if (rowResizer) {
          e.stopPropagation();
          startRowResize(e, parseInt(rowResizer.dataset.resizeRow, 10));
          return;
        }

        // Corner Select All
        if (e.target.closest('#corner-select-all')) {
          const sheet = getActiveSheet();
          selection = { startRow: 0, startCol: 0, endRow: sheet.rows - 1, endCol: sheet.cols - 1 };
          renderGrid();
          updateFormulaBarAndToolbar();
          return;
        }

        // Column Header Click -> Select Entire Column
        const colHeader = e.target.closest('.col-header');
        if (colHeader) {
          const c = parseInt(colHeader.dataset.col, 10);
          const sheet = getActiveSheet();
          selection = { startRow: 0, startCol: c, endRow: sheet.rows - 1, endCol: c };
          renderGrid();
          updateFormulaBarAndToolbar();
          return;
        }

        // Row Header Click -> Select Entire Row
        const rowHeader = e.target.closest('.row-header');
        if (rowHeader) {
          const r = parseInt(rowHeader.dataset.row, 10);
          const sheet = getActiveSheet();
          selection = { startRow: r, startCol: 0, endRow: r, endCol: sheet.cols - 1 };
          renderGrid();
          updateFormulaBarAndToolbar();
          return;
        }

        // Cell Click / Double Tap
        const cellTd = e.target.closest('.grid-cell');
        if (cellTd && !e.target.classList.contains('cell-editor-input')) {
          const r = parseInt(cellTd.dataset.row, 10);
          const c = parseInt(cellTd.dataset.col, 10);
          const key = cellTd.dataset.key;
          const now = Date.now();

          if (now - lastTapTime < 340 && lastTapKey === key) {
            openInlineEditor(cellTd, r, c);
            lastTapTime = 0;
            return;
          }
          lastTapTime = now;
          lastTapKey = key;

          if (e.shiftKey) {
            selection.endRow = r;
            selection.endCol = c;
          } else {
            selection = { startRow: r, startCol: c, endRow: r, endCol: c };
            if (e.pointerType === 'mouse') {
              isDraggingSelection = true;
            }
          }
          renderGrid();
          updateFormulaBarAndToolbar();
        }
      });

      gridViewport.addEventListener('pointermove', (e) => {
        if (!isDraggingSelection) return;
        const cellTd = document.elementFromPoint(e.clientX, e.clientY)?.closest('.grid-cell');
        if (cellTd) {
          const r = parseInt(cellTd.dataset.row, 10);
          const c = parseInt(cellTd.dataset.col, 10);
          if (r !== selection.endRow || c !== selection.endCol) {
            selection.endRow = r;
            selection.endCol = c;
            renderGrid();
            updateFormulaBarAndToolbar();
          }
        }
      });

      window.addEventListener('pointerup', () => {
        isDraggingSelection = false;
      });

      function openInlineEditor(td, r, c) {
        if (isEditingCell) return;
        isEditingCell = true;
        const sheet = getActiveSheet();
        const key = getCellKey(r, c);
        const existing = sheet.cells[key]?.raw || '';

        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'cell-editor-input';
        input.value = existing;
        td.textContent = '';
        td.appendChild(input);
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);

        const commitEdit = (moveDown = false) => {
          if (!isEditingCell) return;
          isEditingCell = false;
          setCellRawValue(r, c, input.value);
          if (moveDown && r + 1 < sheet.rows) {
            selection = { startRow: r + 1, startCol: c, endRow: r + 1, endCol: c };
          }
          persistAndRender();
        };

        input.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            commitEdit(true);
          } else if (ev.key === 'Escape') {
            isEditingCell = false;
            renderGrid();
          }
        });

        input.addEventListener('blur', () => commitEdit(false));
      }

      function setCellRawValue(r, c, rawVal) {
        const sheet = getActiveSheet();
        const key = getCellKey(r, c);
        const prev = sheet.cells[key]?.raw || '';
        if (prev === rawVal) return;

        pushUndoSnapshot();
        if (!sheet.cells[key]) {
          sheet.cells[key] = { raw: rawVal, style: {} };
        } else {
          sheet.cells[key].raw = rawVal;
        }
      }

      // Formula Bar Sync
      const formulaInput = document.getElementById('formula-input');
      formulaInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          setCellRawValue(selection.startRow, selection.startCol, formulaInput.value);
          const sheet = getActiveSheet();
          if (selection.startRow + 1 < sheet.rows) {
            selection.startRow += 1;
            selection.endRow = selection.startRow;
          }
          persistAndRender();
          formulaInput.blur();
        }
      });

      // Keyboard Navigation on Desktop
      window.addEventListener('keydown', (e) => {
        if (isEditingCell || document.activeElement === formulaInput || document.querySelector('.modal-backdrop.open')) {
          return;
        }
        const sheet = getActiveSheet();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
          e.preventDefault();
          performUndo();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
          e.preventDefault();
          performRedo();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
          e.preventDefault();
          copySelection('copy');
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
          e.preventDefault();
          copySelection('cut');
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
          e.preventDefault();
          pasteSelection();
          return;
        }

        let { startRow, startCol } = selection;
        if (e.key === 'ArrowUp') startRow = Math.max(0, startRow - 1);
        else if (e.key === 'ArrowDown') startRow = Math.min(sheet.rows - 1, startRow + 1);
        else if (e.key === 'ArrowLeft') startCol = Math.max(0, startCol - 1);
        else if (e.key === 'ArrowRight') startCol = Math.min(sheet.cols - 1, startCol + 1);
        else if (e.key === 'Delete' || e.key === 'Backspace') {
          clearSelectedCells();
          return;
        } else if (e.key === 'Enter') {
          const td = document.querySelector(`.grid-cell[data-row="${startRow}"][data-col="${startCol}"]`);
          if (td) openInlineEditor(td, startRow, startCol);
          return;
        } else {
          return;
        }

        e.preventDefault();
        selection = { startRow, startCol, endRow: startRow, endCol: startCol };
        renderGrid();
        updateFormulaBarAndToolbar();
      });

      // Column & Row Resizing Logic
      function startColResize(e, colIdx) {
        const sheet = getActiveSheet();
        const startX = e.clientX;
        const startWidth = sheet.colWidths[colIdx] || 105;
        pushUndoSnapshot();

        const onMove = (ev) => {
          const delta = ev.clientX - startX;
          sheet.colWidths[colIdx] = Math.max(54, Math.min(420, startWidth + delta));
          renderGrid();
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          saveStateToIndexedDB(appState);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      }

      function startRowResize(e, rowIdx) {
        const sheet = getActiveSheet();
        const startY = e.clientY;
        const startHeight = sheet.rowHeights[rowIdx] || 32;
        pushUndoSnapshot();

        const onMove = (ev) => {
          const delta = ev.clientY - startY;
          sheet.rowHeights[rowIdx] = Math.max(24, Math.min(180, startHeight + delta));
          renderGrid();
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          saveStateToIndexedDB(appState);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      }

      /* ----------------------------------------------------------------------
         9. FORMATTING, CLIPBOARD, ROWS/COLUMNS & SHEET OPERATIONS
         ---------------------------------------------------------------------- */
      function applyStyleToSelection(stylePatch) {
        const sheet = getActiveSheet();
        const minR = Math.min(selection.startRow, selection.endRow);
        const maxR = Math.max(selection.startRow, selection.endRow);
        const minC = Math.min(selection.startCol, selection.endCol);
        const maxC = Math.max(selection.startCol, selection.endCol);

        pushUndoSnapshot();
        for (let r = minR; r <= maxR; r++) {
          for (let c = minC; c <= maxC; c++) {
            const key = getCellKey(r, c);
            if (!sheet.cells[key]) sheet.cells[key] = { raw: '', style: {} };
            sheet.cells[key].style = { ...sheet.cells[key].style, ...stylePatch };
          }
        }
        persistAndRender();
      }

      function clearSelectedCells() {
        const sheet = getActiveSheet();
        const minR = Math.min(selection.startRow, selection.endRow);
        const maxR = Math.max(selection.startRow, selection.endRow);
        const minC = Math.min(selection.startCol, selection.endCol);
        const maxC = Math.max(selection.startCol, selection.endCol);

        pushUndoSnapshot();
        for (let r = minR; r <= maxR; r++) {
          for (let c = minC; c <= maxC; c++) {
            const key = getCellKey(r, c);
            if (sheet.cells[key]) sheet.cells[key].raw = '';
          }
        }
        persistAndRender();
      }

      function copySelection(mode) {
        const sheet = getActiveSheet();
        const minR = Math.min(selection.startRow, selection.endRow);
        const maxR = Math.max(selection.startRow, selection.endRow);
        const minC = Math.min(selection.startCol, selection.endCol);
        const maxC = Math.max(selection.startCol, selection.endCol);

        const items = [];
        const keys = [];
        for (let r = minR; r <= maxR; r++) {
          for (let c = minC; c <= maxC; c++) {
            const k = getCellKey(r, c);
            keys.push(k);
            items.push({
              dRow: r - minR,
              dCol: c - minC,
              data: sheet.cells[k] ? JSON.parse(JSON.stringify(sheet.cells[k])) : { raw: '', style: {} }
            });
          }
        }
        clipboardData = { mode, items, keys };
        renderGrid();
        showToast(mode === 'cut' ? 'Cut selection' : 'Copied selection');
      }

      function pasteSelection() {
        if (!clipboardData) {
          showToast('Nothing in clipboard to paste');
          return;
        }
        const sheet = getActiveSheet();
        pushUndoSnapshot();

        if (clipboardData.mode === 'cut') {
          clipboardData.keys.forEach((k) => {
            delete sheet.cells[k];
          });
        }

        clipboardData.items.forEach((item) => {
          const targetR = selection.startRow + item.dRow;
          const targetC = selection.startCol + item.dCol;
          if (targetR < sheet.rows && targetC < sheet.cols) {
            sheet.cells[getCellKey(targetR, targetC)] = JSON.parse(JSON.stringify(item.data));
          }
        });

        if (clipboardData.mode === 'cut') {
          clipboardData = null;
        }
        persistAndRender();
        showToast('Pasted');
      }

      function insertRow() {
        const sheet = getActiveSheet();
        pushUndoSnapshot();
        const atRow = selection.startRow + 1;
        const newCells = {};
        Object.entries(sheet.cells).forEach(([k, val]) => {
          const ref = parseCellRef(k);
          if (!ref) return;
          if (ref.row >= atRow) {
            newCells[getCellKey(ref.row + 1, ref.col)] = val;
          } else {
            newCells[k] = val;
          }
        });
        sheet.cells = newCells;
        sheet.rows += 1;
        persistAndRender();
        showToast('Inserted row');
      }

      function deleteRow() {
        const sheet = getActiveSheet();
        if (sheet.rows <= 2) return;
        pushUndoSnapshot();
        const delRow = selection.startRow;
        const newCells = {};
        Object.entries(sheet.cells).forEach(([k, val]) => {
          const ref = parseCellRef(k);
          if (!ref || ref.row === delRow) return;
          if (ref.row > delRow) {
            newCells[getCellKey(ref.row - 1, ref.col)] = val;
          } else {
            newCells[k] = val;
          }
        });
        sheet.cells = newCells;
        sheet.rows -= 1;
        selection.startRow = Math.min(selection.startRow, sheet.rows - 1);
        selection.endRow = selection.startRow;
        persistAndRender();
        showToast('Deleted row');
      }

      function insertCol() {
        const sheet = getActiveSheet();
        pushUndoSnapshot();
        const atCol = selection.startCol + 1;
        const newCells = {};
        Object.entries(sheet.cells).forEach(([k, val]) => {
          const ref = parseCellRef(k);
          if (!ref) return;
          if (ref.col >= atCol) {
            newCells[getCellKey(ref.row, ref.col + 1)] = val;
          } else {
            newCells[k] = val;
          }
        });
        sheet.cells = newCells;
        sheet.cols += 1;
        persistAndRender();
        showToast('Inserted column');
      }

      function deleteCol() {
        const sheet = getActiveSheet();
        if (sheet.cols <= 2) return;
        pushUndoSnapshot();
        const delCol = selection.startCol;
        const newCells = {};
        Object.entries(sheet.cells).forEach(([k, val]) => {
          const ref = parseCellRef(k);
          if (!ref || ref.col === delCol) return;
          if (ref.col > delCol) {
            newCells[getCellKey(ref.row, ref.col - 1)] = val;
          } else {
            newCells[k] = val;
          }
        });
        sheet.cells = newCells;
        sheet.cols -= 1;
        selection.startCol = Math.min(selection.startCol, sheet.cols - 1);
        selection.endCol = selection.startCol;
        persistAndRender();
        showToast('Deleted column');
      }

      /* ----------------------------------------------------------------------
         10. TOOLBAR & MODAL BUTTON WIRING
         ---------------------------------------------------------------------- */
      document.getElementById('btn-undo').addEventListener('click', performUndo);
      document.getElementById('btn-redo').addEventListener('click', performRedo);
      document.getElementById('btn-cut').addEventListener('click', () => copySelection('cut'));
      document.getElementById('btn-copy').addEventListener('click', () => copySelection('copy'));
      document.getElementById('btn-paste').addEventListener('click', pasteSelection);

      document.getElementById('btn-bold').addEventListener('click', () => {
        const sheet = getActiveSheet();
        const cur = sheet.cells[getCellKey(selection.startRow, selection.startCol)]?.style?.bold;
        applyStyleToSelection({ bold: !cur });
      });

      document.getElementById('btn-italic').addEventListener('click', () => {
        const sheet = getActiveSheet();
        const cur = sheet.cells[getCellKey(selection.startRow, selection.startCol)]?.style?.italic;
        applyStyleToSelection({ italic: !cur });
      });

      document.getElementById('input-text-color').addEventListener('change', (e) => {
        applyStyleToSelection({ color: e.target.value });
      });

      document.getElementById('input-bg-color').addEventListener('change', (e) => {
        applyStyleToSelection({ bg: e.target.value });
      });

      document.getElementById('btn-clear-color').addEventListener('click', () => {
        applyStyleToSelection({ color: '#f1f5f9', bg: '' });
      });

      document.getElementById('btn-align-left').addEventListener('click', () => applyStyleToSelection({ align: 'left' }));
      document.getElementById('btn-align-center').addEventListener('click', () => applyStyleToSelection({ align: 'center' }));
      document.getElementById('btn-align-right').addEventListener('click', () => applyStyleToSelection({ align: 'right' }));

      document.getElementById('select-number-format').addEventListener('change', (e) => {
        applyStyleToSelection({ format: e.target.value });
      });

      document.getElementById('btn-add-row').addEventListener('click', insertRow);
      document.getElementById('btn-del-row').addEventListener('click', deleteRow);
      document.getElementById('btn-add-col').addEventListener('click', insertCol);
      document.getElementById('btn-del-col').addEventListener('click', deleteCol);

      document.getElementById('btn-freeze-toggle').addEventListener('click', () => {
        const sheet = getActiveSheet();
        pushUndoSnapshot();
        const next = !(sheet.freezeTopRow || sheet.freezeFirstCol);
        sheet.freezeTopRow = next;
        sheet.freezeFirstCol = next;
        persistAndRender();
        showToast(next ? '❄️ Top row & first column frozen' : 'Unfroze panes');
      });

      // Workbook Switching & Management
      document.getElementById('workbook-select').addEventListener('change', (e) => {
        appState.activeWorkbookId = e.target.value;
        selection = { startRow: 0, startCol: 0, endRow: 0, endCol: 0 };
        undoStack = [];
        redoStack = [];
        persistAndRender();
      });

      document.getElementById('btn-workbook-menu').addEventListener('click', () => {
        document.getElementById('input-rename-wb').value = getActiveWorkbook().name;
        openModal('modal-workbook');
      });

      document.getElementById('btn-create-wb').addEventListener('click', () => {
        const nameInput = document.getElementById('input-new-wb-name');
        const name = nameInput.value.trim() || `Workbook ${appState.workbooks.length + 1}`;
        const sheet = createBlankSheet('Sheet 1');
        const wb = { id: 'wb_' + Date.now(), name, activeSheetId: sheet.id, sheets: [sheet] };
        appState.workbooks.push(wb);
        appState.activeWorkbookId = wb.id;
        nameInput.value = '';
        closeModal('modal-workbook');
        persistAndRender();
        showToast(`Created "${name}"`);
      });

      document.getElementById('btn-rename-wb').addEventListener('click', () => {
        const name = document.getElementById('input-rename-wb').value.trim();
        if (!name) return;
        getActiveWorkbook().name = name;
        closeModal('modal-workbook');
        persistAndRender();
        showToast('Workbook renamed');
      });

      document.getElementById('btn-delete-wb').addEventListener('click', () => {
        if (appState.workbooks.length <= 1) {
          showToast('Cannot delete the only workbook');
          return;
        }
        const curId = appState.activeWorkbookId;
        appState.workbooks = appState.workbooks.filter((w) => w.id !== curId);
        appState.activeWorkbookId = appState.workbooks[0].id;
        closeModal('modal-workbook');
        persistAndRender();
        showToast('Workbook deleted');
      });

      // Sheet Tabs Actions
      document.getElementById('btn-add-sheet').addEventListener('click', () => {
        const wb = getActiveWorkbook();
        const newSheet = createBlankSheet(`Sheet ${wb.sheets.length + 1}`);
        wb.sheets.push(newSheet);
        wb.activeSheetId = newSheet.id;
        selection = { startRow: 0, startCol: 0, endRow: 0, endCol: 0 };
        persistAndRender();
        showToast(`Added ${newSheet.name}`);
      });

      document.getElementById('btn-save-sheet-name').addEventListener('click', () => {
        const name = document.getElementById('input-rename-sheet').value.trim();
        if (!name) return;
        getActiveSheet().name = name;
        closeModal('modal-sheet-options');
        persistAndRender();
        showToast('Sheet renamed');
      });

      document.getElementById('btn-duplicate-sheet').addEventListener('click', () => {
        const wb = getActiveWorkbook();
        const cur = getActiveSheet();
        const copy = JSON.parse(JSON.stringify(cur));
        copy.id = 'sheet_' + Date.now();
        copy.name = cur.name + ' (Copy)';
        wb.sheets.push(copy);
        wb.activeSheetId = copy.id;
        closeModal('modal-sheet-options');
        persistAndRender();
        showToast('Sheet duplicated');
      });

      document.getElementById('btn-delete-sheet').addEventListener('click', () => {
        const wb = getActiveWorkbook();
        if (wb.sheets.length <= 1) {
          showToast('Workbook must have at least 1 sheet');
          return;
        }
        const curId = wb.activeSheetId;
        wb.sheets = wb.sheets.filter((s) => s.id !== curId);
        wb.activeSheetId = wb.sheets[0].id;
        closeModal('modal-sheet-options');
        persistAndRender();
        showToast('Sheet deleted');
      });

      // Templates Modal
      document.getElementById('btn-open-templates').addEventListener('click', () => {
        const grid = document.getElementById('template-list-grid');
        grid.innerHTML = '';
        TEMPLATES.forEach((tpl) => {
          const card = document.createElement('div');
          card.className = 'template-card';
          card.innerHTML = `<div class="t-title">${tpl.title}</div><div class="t-desc">${tpl.desc}</div>`;
          card.addEventListener('click', () => {
            const wb = getActiveWorkbook();
            const cleanTitle = tpl.title.replace(/^[^\w]+/, '').trim();
            const sheet = buildTemplateSheet(cleanTitle, tpl);
            wb.sheets.push(sheet);
            wb.activeSheetId = sheet.id;
            selection = { startRow: 0, startCol: 0, endRow: 0, endCol: 0 };
            closeModal('modal-templates');
            persistAndRender();
            showToast(`Loaded "${cleanTitle}" template`);
          });
          grid.appendChild(card);
        });
        openModal('modal-templates');
      });

      // Find & Replace
      document.getElementById('btn-find-replace').addEventListener('click', () => openModal('modal-find'));

      document.getElementById('btn-find-next').addEventListener('click', () => {
        const query = document.getElementById('input-find-text').value.trim().toLowerCase();
        if (!query) return;
        const sheet = getActiveSheet();
        for (let r = 0; r < sheet.rows; r++) {
          for (let c = 0; c < sheet.cols; c++) {
            if (r === selection.startRow && c <= selection.startCol) continue;
            if (r < selection.startRow) continue;
            const k = getCellKey(r, c);
            const raw = String(sheet.cells[k]?.raw || '').toLowerCase();
            if (raw.includes(query)) {
              selection = { startRow: r, startCol: c, endRow: r, endCol: c };
              renderGrid();
              updateFormulaBarAndToolbar();
              showToast(`Found at ${k}`);
              return;
            }
          }
        }
        showToast('No more matches found');
      });

      document.getElementById('btn-replace-all').addEventListener('click', () => {
        const query = document.getElementById('input-find-text').value;
        const rep = document.getElementById('input-replace-text').value;
        if (!query) return;
        const sheet = getActiveSheet();
        let count = 0;
        pushUndoSnapshot();
        Object.keys(sheet.cells).forEach((k) => {
          const raw = String(sheet.cells[k]?.raw || '');
          if (raw.includes(query)) {
            sheet.cells[k].raw = raw.split(query).join(rep);
            count++;
          }
        });
        closeModal('modal-find');
        persistAndRender();
        showToast(`Replaced in ${count} cell(s)`);
      });

      // Formula Reference Helper
      document.getElementById('btn-formula-help').addEventListener('click', () => {
        const list = [
          { syntax: '=SUM(B2:B10)', desc: 'Adds all numbers in a range' },
          { syntax: '=AVERAGE(B2:B10)', desc: 'Calculates the arithmetic mean' },
          { syntax: '=MIN(B2:B10)', desc: 'Finds the lowest number' },
          { syntax: '=MAX(B2:B10)', desc: 'Finds the highest number' },
          { syntax: '=COUNT(B2:B10)', desc: 'Counts numeric cells' },
          { syntax: '=COUNTA(A2:A10)', desc: 'Counts all non-empty cells' },
          { syntax: '=PRODUCT(B2:C2)', desc: 'Multiplies numbers together' },
          { syntax: '=ROUND(B2, 2)', desc: 'Rounds a number to 2 decimal places' },
          { syntax: '=IF(C2>100, "High", "Normal")', desc: 'Conditional logic check' }
        ];
        const container = document.getElementById('formula-list-container');
        container.innerHTML = '';
        list.forEach((item) => {
          const row = document.createElement('div');
          row.className = 'template-card';
          row.innerHTML = `<code style="color:var(--accent-green);font-weight:600;">${item.syntax}</code><span style="color:var(--text-secondary);font-size:11px;">${item.desc}</span>`;
          row.addEventListener('click', () => {
            formulaInput.value = item.syntax;
            closeModal('modal-formulas');
            formulaInput.focus();
          });
          container.appendChild(row);
        });
        openModal('modal-formulas');
      });

      /* ----------------------------------------------------------------------
         11. BACKUP (JSON/CSV) & 7-FILE GITHUB PAGES GENERATOR
         ---------------------------------------------------------------------- */
      document.getElementById('btn-open-backup').addEventListener('click', () => openModal('modal-backup'));

      document.getElementById('btn-export-json').addEventListener('click', () => {
        const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
        triggerDownload(blob, `shankar-sheets-backup-${new Date().toISOString().slice(0, 10)}.json`);
        showToast('JSON backup downloaded');
      });

      document.getElementById('btn-export-csv').addEventListener('click', () => {
        const sheet = getActiveSheet();
        const lines = [];
        for (let r = 0; r < sheet.rows; r++) {
          const rowVals = [];
          let hasData = false;
          for (let c = 0; c < sheet.cols; c++) {
            const val = evaluateCellValue(sheet, getCellKey(r, c));
            if (val !== '') hasData = true;
            const escaped = `"${String(val).replace(/"/g, '""')}"`;
            rowVals.push(escaped);
          }
          if (hasData) lines.push(rowVals.join(','));
        }
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        triggerDownload(blob, `${sheet.name.replace(/\s+/g, '_')}.csv`);
        showToast('CSV exported');
      });

      document.getElementById('input-import-json').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
          try {
            const parsed = JSON.parse(ev.target.result);
            if (!parsed || !Array.isArray(parsed.workbooks) || !parsed.workbooks.length) {
              throw new Error('Invalid backup format');
            }
            appState = parsed;
            selection = { startRow: 0, startCol: 0, endRow: 0, endCol: 0 };
            undoStack = [];
            redoStack = [];
            closeModal('modal-backup');
            persistAndRender();
            showToast('✅ Backup restored successfully!');
          } catch (err) {
            showToast('❌ Invalid JSON backup file');
          }
        };
        reader.readAsText(file);
        e.target.value = '';
      });

      // Split & Download All 7 Files for GitHub Pages Repository
      document.getElementById('btn-download-github-bundle').addEventListener('click', async () => {
        const fullHtml = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
        const styleMatch = fullHtml.match(/<style>([\s\S]*?)<\/style>/);
        const scriptMatch = fullHtml.match(/<script>([\s\S]*?)<\/script>/);

        const cssCode = styleMatch ? styleMatch[1].trim() : '';
        const jsCode = scriptMatch ? scriptMatch[1].trim() : '';

        const cleanIndexHtml = fullHtml
          .replace(/<style>[\s\S]*?<\/style>/, '<link rel="stylesheet" href="./style.css" />')
          .replace(/<script>[\s\S]*?<\/script>/, '<script src="./app.js"><\/script>');

        const swCode = `const CACHE_NAME = 'shankar-sheets-v1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      return cached || fetch(event.request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      }).catch(() => caches.match('./index.html'));
    })
  );
});`;

        const filesToDownload = [
          { name: 'index.html', blob: new Blob([cleanIndexHtml], { type: 'text/html' }) },
          { name: 'style.css', blob: new Blob([cssCode], { type: 'text/css' }) },
          { name: 'app.js', blob: new Blob([jsCode], { type: 'application/javascript' }) },
          { name: 'manifest.json', blob: new Blob([JSON.stringify(manifestObject, null, 2)], { type: 'application/manifest+json' }) },
          { name: 'sw.js', blob: new Blob([swCode], { type: 'application/javascript' }) },
          { name: 'icon-192.png', blob: dataUrlToBlob(icon192Url) },
          { name: 'icon-512.png', blob: dataUrlToBlob(icon512Url) }
        ];

        for (let i = 0; i < filesToDownload.length; i++) {
          triggerDownload(filesToDownload[i].blob, filesToDownload[i].name);
          await new Promise((r) => setTimeout(r, 320));
        }
        showToast('📦 All 7 GitHub Pages files downloaded!');
      });

      function dataUrlToBlob(dataUrl) {
        const [header, base64] = dataUrl.split(',');
        const mime = header.match(/:(.*?);/)[1];
        const bin = atob(base64);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return new Blob([arr], { type: mime });
      }

      function triggerDownload(blob, filename) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }

      /* ----------------------------------------------------------------------
         12. MODAL & TOAST UTILITIES
         ---------------------------------------------------------------------- */
      function openModal(id) {
        document.getElementById(id).classList.add('open');
      }

      function closeModal(id) {
        document.getElementById(id).classList.remove('open');
      }

      document.querySelectorAll('[data-close-modal]').forEach((btn) => {
        btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
      });

      document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
        backdrop.addEventListener('click', (e) => {
          if (e.target === backdrop) backdrop.classList.remove('open');
        });
      });

      function showToast(msg) {
        const container = document.getElementById('toast-container');
        const el = document.createElement('div');
        el.className = 'toast';
        el.textContent = msg;
        container.appendChild(el);
        setTimeout(() => el.remove(), 2600);
      }

      function escapeHtml(str) {
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
      }

      /* ----------------------------------------------------------------------
         13. INITIALIZE APPLICATION
         ---------------------------------------------------------------------- */
      async function init() {
        const saved = await loadStateFromIndexedDB();
        appState = saved && Array.isArray(saved.workbooks) && saved.workbooks.length
          ? saved
          : createDefaultState();

        updateUndoRedoButtons();
        persistAndRender();
      }

      init();
    })();