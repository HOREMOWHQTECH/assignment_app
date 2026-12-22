// Printable monthly assignment record for members without internet/phone.
// Download generates a standalone HTML file; Print opens the same sheet in
// a print window. Numbers written in the boxes are OCR'd on scan upload
// and always confirmed by the overseer before anything is applied.

const ROWS = [
  ['Messages listened to (total)', ''],
  ['Souls won (total)', ''],
  ['Prayer time — hours', ''],
  ['Prayer time — minutes', ''],
  ['Fasting days this month', ''],
  ['Bible chapters read (total)', ''],
]

function line(label, width = '70%') {
  return `<div class="line"><span>${label}</span><i style="width:${width}"></i></div>`
}

export function buildOfflineFormHTML() {
  const rows = ROWS.map(([label]) => `
    <div class="row"><span class="label">${label}</span><span class="box"></span></div>`).join('')

  return `<!doctype html><html><head><meta charset="utf-8"><title>HOREMOW Monthly Assignment Record</title>
<style>
  @page { size: A4; margin: 14mm; }
  body{font-family:Arial,Helvetica,sans-serif;color:#14201a;margin:0;padding:24px}
  .sheet{max-width:720px;margin:0 auto;border:2px solid #14201a;border-radius:10px;padding:28px 32px}
  h1{margin:0;font-size:22px;text-align:center}
  .sub{text-align:center;color:#5f7268;font-size:12px;margin:4px 0 18px}
  .line{display:flex;align-items:flex-end;gap:10px;margin:12px 0;font-size:13px}
  .line span{white-space:nowrap;font-weight:bold}
  .line i{flex:1;border-bottom:1.5px solid #14201a;height:18px}
  .row{display:flex;align-items:center;justify-content:space-between;padding:9px 0;border-bottom:1px solid #dfe8e2;font-size:14px}
  .box{display:inline-block;width:44px;height:28px;border:1.5px solid #14201a;border-radius:5px}
  .names{margin:6px 0 2px 12px}
  .names .line{margin:7px 0}
  .sig{display:flex;gap:24px;margin-top:26px}
  .sig .line{flex:1}
  .foot{margin-top:18px;font-size:11px;color:#5f7268;text-align:center;line-height:1.5}
</style></head><body><div class="sheet">
<h1>HOREMOW Monthly Assignment Record</h1>
<p class="sub">Fill in ink, print numbers clearly inside the boxes, then give the sheet to your overseer to scan.</p>
${line('Member full name')}
${line('Email address')}
${line('Month (YYYY-MM)')}
${line('Country / State / Region')}
${line('Chapter / Zone')}
${rows}
${line('Bible book read (e.g. John)')}
${line('Books finished (titles)')}
<div class="names">
  ${line('Soul won — name 1', '55%')}
  ${line('Soul won — name 2', '55%')}
  ${line('Soul won — name 3', '55%')}
  ${line('Soul won — name 4', '55%')}
</div>
<div class="sig">
  <div class="line"><span>Member signature</span><i></i></div>
  <div class="line"><span>Date</span><i></i></div>
</div>
<div class="sig">
  <div class="line"><span>Overseer signature</span><i></i></div>
  <div class="line"><span>Date received</span><i></i></div>
</div>
<p class="foot">HOREMOW Assignment Tracker — offline record. The overseer scans this sheet, checks the readings, and uploads it so your progress is updated.</p>
</div></body></html>`
}

export function downloadOfflineForm() {
  const blob = new Blob([buildOfflineFormHTML()], { type: 'text/html' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'horemow-monthly-assignment-record.html'
  a.click()
  URL.revokeObjectURL(url)
}

export function printOfflineForm() {
  const win = window.open('', '_blank')
  if (!win) return false
  win.document.write(buildOfflineFormHTML())
  win.document.close()
  win.focus()
  setTimeout(() => win.print(), 350)
  return true
}

export default function OfflineFormTemplate() {
  return (
    <div className="admin-section">
      <h2>Offline form template</h2>
      <p className="sub">
        Monthly paper record for members without internet or a phone. Download or print it, the member fills it in ink,
        then scan and upload it below — readings are OCR-filled and you confirm before anything is applied.
      </p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="btn pri" type="button" onClick={downloadOfflineForm}>Download template</button>
        <button className="btn out" type="button" onClick={printOfflineForm}>Print template</button>
      </div>
    </div>
  )
}
