(() => {
  'use strict';

  const types = {
    invoice: {name:'Invoice', plural:'Invoices', party:'Bill to', due:'Payment due', item:'Product or service', total:'Invoice total', tint:'#fbf0d5', ink:'#85601d', path:'M5 3h14v18l-3-2-4 2-4-2-3 2z M8 8h8 M8 12h8'},
    receipt: {name:'Receipt', plural:'Receipts', party:'Received from', item:'Payment for', total:'Amount received', tint:'#e6f2e9', ink:'#397452', path:'M4 6h16v13H4z M4 10h16 M13 15h4'},
    estimate: {name:'Estimate', plural:'Estimates', party:'Prepared for', due:'Valid until', item:'Product or service', total:'Estimated total', tint:'#f1eee4', ink:'#6c654e', path:'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h5'},
    expense: {name:'Expense', plural:'Expenses', party:'Paid to', item:'Expense description', total:'Expense total', tint:'#efede8', ink:'#625e51', path:'M4 6h16v13H4z M4 9h16 M16 13h4 M7 4h10'},
    purchase_order: {name:'Purchase order', plural:'Purchase orders', party:'Supplier', due:'Delivery due', item:'Product or material', total:'Order total', tint:'#f8edcf', ink:'#88692d', path:'M2 4h3l3 11h10l3-8H6 M10 19a1 1 0 1 1-2 0 1 1 0 0 1 2 0 M19 19a1 1 0 1 1-2 0 1 1 0 0 1 2 0'}
  };
  const taxModes = {add:'Add tax to base price',inclusive:'Extract tax from gross price',remove:'Remove tax from gross price',none:'No tax'};
  const units = ['sft','ft','pcs','set','job','hours'];
  const taxes = ['GST','VAT','Sales Tax'];
  const payments = ['Cash','UPI','Bank transfer','Card','Cheque','Other'];
  const categories = ['Materials','Labour','Installation','Transport','Office','Other'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const svg = (path,size=18) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"></path></svg>`;
  const money = n => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(n||0);
  const day = date => date ? new Date(date+'T12:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'short',year:'numeric'}):'—';
  const options = (values,selected) => values.map(v=>`<option value="${esc(v)}" ${v===selected?'selected':''}>${esc(v)}</option>`).join('');
  const btn = (action,label,style='btn')=>`<button type="button" class="${style}" data-fn="${esc(action)}">${esc(label)}</button>`;
  const field=(label,name,value='',type='text',attrs='')=>`<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
  const select=(label,name,markup)=>`<label>${esc(label)}<select name="${name}" class="select">${markup}</select></label>`;
  const objectOptions=(obj,value)=>Object.entries(obj).map(([v,l])=>`<option value="${esc(v)}" ${v===value?'selected':''}>${esc(l)}</option>`).join('');
  function scaled(value, places) {
    const match = /^(\d{1,12})(?:\.(\d+))?$/.exec(String(value || 0));
    if (!match || (match[2]?.length || 0) > places) return 0n;
    return BigInt(match[1] + (match[2] || '').padEnd(places,'0'));
  }
  function calc(item,mode) {
    const round = (n,d) => (n + d / 2n) / d;
    const entered = round(scaled(item.quantity,3) * scaled(item.rate,2),1000n);
    const percent = mode==='none' ? 0n : scaled(item.taxRate,2);
    const net = ['inclusive','remove'].includes(mode) ? round(entered*10000n,10000n+percent) : entered;
    const removed = mode==='remove' ? entered-net : 0n;
    const tax = mode==='add' ? round(net*percent,10000n) : mode==='inclusive' ? entered-net : 0n;
    return {subtotal:Number(net)/100,tax:Number(tax)/100,total:Number(net+tax)/100,removedTax:Number(removed)/100};
  }
  function totalRows(totals,label,grand='Gross total') {
    return `<div class="fin-totals"><div><span>Net subtotal</span><b>${money(totals.subtotal)}</b></div><div><span>${esc(label)}</span><b>${money(totals.tax)}</b></div>${totals.removedTax?'<div><span>Tax removed</span><b>'+money(totals.removedTax)+'</b></div>':''}<div class="fin-grand"><strong>${esc(grand)}</strong><b>${money(totals.total)}</b></div></div>`;
  }
  function download(blob, filename) {
    const url=URL.createObjectURL(blob), anchor=document.createElement('a');
    anchor.href=url;anchor.download=filename;document.body.append(anchor);anchor.click();anchor.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }

  window.mountFinance = async function(host,ctx) {
    let state, query='', filter='', editor, currentDialog;
    host.innerHTML='<div class="fin-head"><h1>Billing &amp; exports</h1></div><div class="fin-block fin-empty" role="status">Loading billing records…</div>';
    try { state=await ctx.api('finance') } catch(error) {
      if(host.isConnected) {
        host.innerHTML=`<h1>Billing &amp; exports</h1><div class="fin-errorbox" role="alert">${esc(error.message)} ${btn('retry','Retry')}</div>`;
        host.querySelector('button').onclick=()=>window.mountFinance(host,ctx);
      }
      return;
    }
    if(!host.isConnected)return;
    function documentTable(){
      const records=state.documents.filter(d=>(!filter||d.type===filter)&&[d.number,d.party,d.reference,types[d.type]?.name].join(' ').toLowerCase().includes(query.toLowerCase()));
      if(!records.length)return `<div class="fin-empty">${state.documents.length?'No documents match these filters.':'Your saved documents will appear here.'}</div>`;
      return `<div class="fin-table"><table><thead><tr><th>Document</th><th>Type</th><th>Customer / supplier</th><th>Date</th><th class="amount">Gross total</th><th></th></tr></thead><tbody>${records.map(d=>`<tr><td><strong>${esc(d.number)}</strong></td><td><span class="fin-type">${esc(types[d.type]?.name||d.type)}</span></td><td>${esc(d.party)}</td><td>${esc(day(d.date))}</td><td class="amount">${money(d.total)}</td><td>${btn('open:'+d.id,'Open','linkbtn')}</td></tr>`).join('')}</tbody></table></div><div class="fin-count">${records.length} document${records.length===1?'':'s'}</div>`;
    }
    function render() {
      host.innerHTML=`<div class="fin-head"><h1>Billing &amp; exports</h1><p>Create sales and purchase documents, calculate tax, and export your CRM records.</p></div>
      <div class="fin-launch">${Object.entries(types).map(([key,t])=>`<button type="button" data-fn="new:${key}"><span class="fin-icon" style="background:${t.tint};color:${t.ink}">${svg(t.path,21)}</span><strong>New ${t.name.toLowerCase()}</strong></button>`).join('')}</div>
      <section class="fin-block"><div class="fin-block-head"><h2>Saved documents</h2><div class="fin-filters">${btn('expense-report','Expense report')}<input type="search" id="fin-search" placeholder="Number or customer" aria-label="Search documents" value="${esc(query)}"><select class="select" id="fin-filter" aria-label="Document type"><option value="">All types</option>${Object.entries(types).map(([k,t])=>`<option value="${k}" ${filter===k?'selected':''}>${t.plural}</option>`).join('')}</select></div></div><div id="fin-records">${documentTable()}</div></section>
      <div class="fin-extras"><section class="fin-block"><div class="fin-block-head"><div><h2>CSV downloads</h2><p class="fin-sub">Open in Excel or Google Sheets.</p></div></div><div class="fin-tools">${[['leads','Leads'],['employees','Employees'],['documents','Billing documents'],['template','Blank lead template']].map(([key,l])=>`<button type="button" class="btn" data-fn="export:${key}">${svg('M12 3v12m-5-5 5 5 5-5 M4 16v4h16v-4',15)}${l}</button>`).join('')}</div><div class="fin-export-status" role="status"></div></section>
      <section class="fin-block"><div class="fin-block-head"><h2>Tax calculator</h2></div><div class="fin-calc">${select('Calculation','quickMode',objectOptions(taxModes,'add'))}${select('Tax type','quickTax',options(taxes,'GST'))}${field('Amount (₹)','quickAmount','','number','min="0" max="1000000000" step="0.01" placeholder="0.00"')}${field('Rate (%)','quickRate','','number','min="0" max="100" step="0.01" placeholder="0"')}<output aria-live="polite">Enter an amount and tax rate.</output></div></section></div>`;
    }
    function quickCalc() {
      const panel=host.querySelector('.fin-calc'),get=n=>panel.querySelector('[name="'+n+'"]');
      const mode=get('quickMode').value, tax=get('quickTax').value, rate=get('quickRate'),amount=get('quickAmount'),out=panel.querySelector('output');
      rate.disabled=mode==='none';get('quickTax').disabled=mode==='none';
      if(!amount.value||(mode!=='none'&&!rate.value)){out.textContent='Enter '+(mode==='none'?'an amount.':'an amount and tax rate.');return}
      if(!amount.checkValidity()||(mode!=='none'&&!rate.checkValidity())){out.textContent='Enter a positive amount or zero and a tax rate from 0 to 100.';return}
      const result=calc({quantity:1,rate:amount.value,taxRate:rate.value},mode);
      out.innerHTML=`Net <b>${money(result.subtotal)}</b> · ${mode==='none'?'Tax':esc(tax)} <b>${money(result.tax)}</b> · Final <b>${money(result.total)}</b>${mode==='remove'?' · Removed '+money(result.removedTax):''}`;
    }
    async function exportFile(key,button) {
      const status=host.querySelector('.fin-export-status');status.textContent='';button.disabled=true;
      try {
        if(key==='template'){download(new Blob(['\uFEFFCustomer name,Phone number\r\n'],{type:'text/csv;charset=utf-8'}),'kingdom-lead-template.csv');status.textContent='Template downloaded. Enter one customer per row, then choose Import CSV under All leads.';return}
        const response=await fetch('/api/export/'+key,{headers:ctx.portal?{'X-CRM-Portal':'sales'}:{},cache:'no-store'});
        if(!response.ok){let msg;try{msg=(await response.json()).error}catch{}throw Error(msg||'The CSV download failed.')}
        download(await response.blob(),'kingdom-'+key+'-'+ctx.today+'.csv');status.textContent='CSV downloaded.';
      }catch(e){status.textContent=e.message}finally{button.disabled=false}
    }
    function openDialog(title,body){
      currentDialog?.close();
      const d=document.createElement('dialog');d.className='fin-dialog';d.setAttribute('aria-label',title);
      d.innerHTML=`<div class="modalhead"><h2>${esc(title)}</h2><button type="button" class="iconbtn" data-fn="dismiss" aria-label="Close dialog">${svg('m6 6 12 12 M18 6 6 18')}</button></div>${body}`;
      d.onclose=()=>d.remove();document.body.append(d);currentDialog=d;d.showModal();
      d.onclick=event=>{if(event.target.closest('[data-fn="dismiss"]'))d.close()};
      return d;
    }
    function rowMarkup(item,type,mode){
      return `<div class="fin-line">${field(types[type].item,'description',item.description,'text','list="fin-products" maxlength="250" required')}${field('Qty','quantity',item.quantity,'number','min="0.001" max="1000000" step="0.001" required')}${field('Unit','unit',item.unit,'text','list="fin-units" maxlength="20"')}${field(['inclusive','remove'].includes(mode)?'Gross rate (₹)':'Unit rate (₹)','rate',item.rate,'number','min="0" max="1000000000" step="0.01" required')}${field('Tax (%)','taxRate',item.taxRate,'number','min="0" max="100" step="0.01" '+(mode==='none'?'disabled':'required'))}<button type="button" data-fn="remove" aria-label="Remove line" title="Remove line">${svg('M5 7h14 M9 7V4h6v3 M7 7l1 14h8l1-14 M10 10v8 M14 10v8',16)}</button></div>`;
    }
    function defaultItem(){return {description:'',quantity:1,unit:'pcs',rate:'',taxRate:0}}
    function startForm(type,record) {
      const t=types[type], data=record||{}, mode=data.taxMode||'none', tax=data.taxLabel||'GST';
      const requestId=crypto.randomUUID(), customer=['invoice','receipt','estimate'].includes(type);
      const leadOptions='<option value="">Enter party manually</option>'+ctx.leads.map(l=>`<option value="${esc(l.id)}" ${l.id===data.leadId?'selected':''}>${esc(l.name)}${l.phone?' · '+esc(l.phone):''}</option>`).join('');
      const title=(record?'Edit ':'New ')+t.name.toLowerCase();
      editor=openDialog(title,`<form class="fin-form"><datalist id="fin-products">${options(ctx.products)}</datalist><datalist id="fin-units">${options(units)}</datalist>
      <fieldset><legend>${customer?'Customer':'Supplier / payee'}</legend><div class="fin-grid">${customer?select('CRM lead','leadId',leadOptions):''}${field(t.party,'party',data.party,'text','required maxlength="160"')}${field('Phone','partyPhone',data.partyPhone,'tel','maxlength="40"')}${field('Party tax ID / GSTIN','partyTaxId',data.partyTaxId,'text','maxlength="40"')}<label class="fin-all">Address<input name="partyAddress" value="${esc(data.partyAddress)}" maxlength="400"></label></div></fieldset>
      <fieldset><legend>Issuer details</legend><div class="fin-grid">${field('Company address','companyAddress',data.companyAddress,'text','maxlength="400"')}${field('Company tax ID / GSTIN','companyTaxId',data.companyTaxId,'text','maxlength="40"')}</div></fieldset>
      <fieldset><legend>Document details</legend><div class="fin-grid">${field('Document date','date',data.date||ctx.today,'date','required')}${t.due?field(t.due,'dueDate',data.dueDate,'date'):''}${field(type==='receipt'?'Invoice / payment reference':'Reference','reference',data.reference,'text','maxlength="160"')}${['expense','receipt'].includes(type)?select('Payment method','paymentMethod','<option value="">Select method</option>'+options(payments,data.paymentMethod)):''}${type==='expense'?select('Expense category','category',options(categories,data.category||'Materials')):''}</div></fieldset>
      <fieldset><legend>Items and tax</legend><div class="fin-grid" style="margin-bottom:15px">${select('Tax treatment','taxMode',objectOptions(taxModes,mode))}${select('Tax type','taxLabel',options(taxes,tax))}</div><div class="fin-lines">${(data.items||[defaultItem()]).map(item=>rowMarkup(item,type,mode)).join('')}</div><div class="fin-item-foot">${btn('addrow','Add line item')}</div><div class="fin-live-totals" aria-live="polite"></div></fieldset>
      <label style="margin-top:16px">Notes<textarea name="notes" rows="2" maxlength="3000">${esc(data.notes)}</textarea></label><p class="fin-errors" role="alert"></p><div class="modalfoot">${btn('dismiss','Cancel')}<button type="submit" class="btn primary">Save ${t.name.toLowerCase()}</button></div></form>`);
      const d=editor,f=d.querySelector('form'), lines=f.querySelector('.fin-lines');
      const value=name=>f.elements.namedItem(name)?.value||'';
      const items=()=>Array.from(lines.children).map(row=>Object.fromEntries(Array.from(row.querySelectorAll('input')).map(inp=>[inp.name,['quantity','rate','taxRate'].includes(inp.name)?Number(inp.value):inp.value.trim()])));
      function refreshTotals(){
        const mode=value('taxMode');f.elements.namedItem('taxLabel').disabled=mode==='none';
        for(const row of lines.children){
          const rate=row.querySelector('[name=taxRate]');rate.disabled=mode==='none';rate.required=mode!=='none';
          row.querySelector('[name=rate]').parentElement.firstChild.textContent=['inclusive','remove'].includes(mode)?'Gross rate (₹)':'Unit rate (₹)';
          row.querySelector('[data-fn=remove]').disabled=lines.children.length<=1;
        }
        const total={subtotal:0,tax:0,total:0,removedTax:0};
        for(const item of items()){const v=calc(item,mode);for(const k of Object.keys(total))total[k]+=v[k]}
        f.querySelector('.fin-live-totals').innerHTML=totalRows(total,mode==='none'?'Tax':value('taxLabel'),t.total);
      }
      function setDueMin(){const due=f.elements.namedItem('dueDate');if(due)due.min=value('date')}
      f.oninput=()=>{setDueMin();refreshTotals()};
      f.onchange=event=>{
        if(event.target.name==='leadId'&&event.target.value){const lead=ctx.leads.find(l=>l.id===value('leadId'));if(lead){f.elements.party.value=lead.name;f.elements.partyPhone.value=lead.phone||'';f.elements.partyAddress.value=lead.location||'';const first=lines.querySelector('[name=description]');if(!first.value)first.value=lead.product||''}}
        setDueMin();refreshTotals();
      };
      f.onclick=event=>{
        const b=event.target.closest('[data-fn]');if(!b)return;
        if(b.dataset.fn==='addrow'){if(lines.children.length>=100){ctx.notify('A document supports up to 100 line items.');return}lines.insertAdjacentHTML('beforeend',rowMarkup(defaultItem(),type,value('taxMode')));lines.lastElementChild.querySelector('input').focus();refreshTotals()}
        if(b.dataset.fn==='remove'&&lines.children.length>1){b.closest('.fin-line').remove();refreshTotals()}
      };
      f.onsubmit=async event=>{
        event.preventDefault();const submit=f.querySelector('button[type=submit]'),error=f.querySelector('.fin-errors');error.textContent='';
        const body={type,party:value('party').trim(),companyAddress:value('companyAddress'),companyTaxId:value('companyTaxId'),partyTaxId:value('partyTaxId'),partyAddress:value('partyAddress'),partyPhone:value('partyPhone'),leadId:value('leadId'),date:value('date'),dueDate:value('dueDate'),reference:value('reference'),notes:value('notes'),paymentMethod:value('paymentMethod'),category:value('category'),taxMode:value('taxMode'),taxLabel:value('taxLabel'),items:items(),requestId};
        if(body.taxMode==='none')body.items.forEach(i=>i.taxRate=0);
        if(record)body.version=record.version;
        if(!body.party||body.items.some(i=>!i.description)){error.textContent='Enter a party name and description for every line.';return}
        submit.disabled=true;
        try{
          const saved=await ctx.api('finance'+(record?'/'+encodeURIComponent(record.id):''),record?'PATCH':'POST',body);
          state.documents=[saved,...state.documents.filter(item=>item.id!==saved.id)];render();preview(saved);ctx.notify('Saved '+saved.number);
        }catch(e){error.textContent=e.message}finally{submit.disabled=false}
      };
      setDueMin();refreshTotals();
    }
    function paper(doc) {
      const t=types[doc.type],co=state.company,rateLabel=['inclusive','remove'].includes(doc.taxMode)?'Gross rate':'Unit rate';
      const lineTable=doc.items.map(item=>`<tr><td>${esc(item.description)}</td><td>${esc(item.quantity)} ${esc(item.unit)}</td><td>${money(item.rate)}</td><td>${doc.taxMode==='none'?'—':esc(item.taxRate)+'%'}</td><td>${money(item.total)}</td></tr>`).join('');
      const metadata=[['Issued',day(doc.date)],...(t.due&&doc.dueDate?[[t.due,day(doc.dueDate)]]:[]),['Reference',doc.reference],['Payment method',doc.paymentMethod],['Category',doc.category]].filter(([,v])=>v);
      return `<article class="fin-paper"><header class="fin-paperhead"><div class="flex"><img src="/kingdom-enterprises.webp" alt=""><div><h3>${esc(co.name||'Kingdom Enterprises')}</h3><small>${esc(doc.companyAddress||co.city||'Hyderabad')}</small>${doc.companyTaxId?'<small>Tax ID '+esc(doc.companyTaxId)+'</small>':''}</div></div><div><h2>${esc(t.name)}</h2><strong>${esc(doc.number)}</strong></div></header><div class="fin-paperinfo"><div><small>${esc(t.party)}</small><strong>${esc(doc.party)}</strong><address>${esc(doc.partyAddress)}</address>${doc.partyPhone?'<small>'+esc(doc.partyPhone)+'</small>':''}${doc.partyTaxId?'<small>Tax ID '+esc(doc.partyTaxId)+'</small>':''}</div><dl>${metadata.map(([label,val])=>'<dt>'+esc(label)+'</dt><dd>'+esc(val)+'</dd>').join('')}</dl></div><table><thead><tr><th>${esc(t.item)}</th><th>Qty / unit</th><th>${rateLabel}</th><th>${esc(doc.taxMode==='none'?'Tax':doc.taxLabel||'Tax')}</th><th>Amount</th></tr></thead><tbody>${lineTable}</tbody></table>${totalRows(doc,doc.taxMode==='none'?'Tax':doc.taxLabel,t.total)}<p class="fin-sub">${esc(taxModes[doc.taxMode])}${doc.taxMode==='remove'?' · '+money(doc.removedTax)+' removed':''}</p>${doc.notes?'<p class="fin-notes"><b>Notes</b><br>'+esc(doc.notes)+'</p>':''}</article>`;
    }
    function printPaper(title,markup){
      const frame=document.createElement('iframe');frame.title='Print '+title;
      Object.assign(frame.style,{position:'fixed',right:'0',bottom:'0',width:'1px',height:'1px',border:'0',opacity:'0',pointerEvents:'none'});
      frame.onload=()=>{const w=frame.contentWindow;w.addEventListener('afterprint',()=>setTimeout(()=>frame.remove(),500),{once:true});w.focus();w.print()};
      frame.srcdoc='<!doctype html><html><head><meta charset="utf-8"><title>'+esc(title)+'</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/finance.css"><style>@page{size:A4;margin:13mm}body{background:#fff;color:#222;padding:0;margin:0;font-family:Arial,sans-serif}.fin-paper{border:0;border-top:3px solid #a47e28;padding:12px 0}.fin-paper table thead{display:table-header-group}.fin-paper tr,.fin-totals{break-inside:avoid}.fin-paperhead,.fin-paperinfo{flex-wrap:nowrap}.fin-paper table{font-size:12px}.fin-paper table th{font-size:12px}.fin-paper table td,.fin-paper table th{padding:8px 4px}</style></head><body>'+markup+'</body></html>';
      document.body.append(frame);
    }
    function expenseReport(){
      const firstDay=ctx.today.slice(0,7)+'-01';
      const d=openDialog('Expense report',`<div class="fin-form"><div class="fin-grid" style="margin:14px 0">${field('From date','from',firstDay,'date','required')}${field('Through date','through',ctx.today,'date','required')}</div><div class="fin-errors" role="alert"></div></div><div class="fin-preview"></div><div class="modalfoot">${btn('dismiss','Close')}${btn('report-print','Print / Save PDF','btn primary')}</div>`);
      const from=d.querySelector('[name=from]'), through=d.querySelector('[name=through]'), report=d.querySelector('.fin-preview'), alert=d.querySelector('.fin-errors'), print=d.querySelector('[data-fn=report-print]');
      function refresh(){
        through.min=from.value;alert.textContent='';print.disabled=false;
        if(!from.value||!through.value||from.value>through.value){alert.textContent='Choose a start date on or before the end date.';report.innerHTML='';print.disabled=true;return}
        const records=state.documents.filter(doc=>doc.type==='expense'&&doc.date>=from.value&&doc.date<=through.value).sort((a,b)=>a.date.localeCompare(b.date)||a.number.localeCompare(b.number));
        const gross=records.reduce((sum,doc)=>sum+Math.round(doc.total*100),0)/100;
        report.innerHTML=`<article class="fin-paper"><header class="fin-paperhead"><div class="flex"><img src="/kingdom-enterprises.webp" alt=""><div><h3>${esc(state.company.name)}</h3><small>${esc(state.company.city)}</small></div></div><div><h2>Expense report</h2><small>${esc(day(from.value))} – ${esc(day(through.value))}</small></div></header><table><thead><tr><th>Date</th><th>Number</th><th>Payee</th><th>Category</th><th>Gross amount</th></tr></thead><tbody>${records.map(doc=>`<tr><td>${esc(day(doc.date))}</td><td>${esc(doc.number)}</td><td>${esc(doc.party)}</td><td>${esc(doc.category||'—')}</td><td>${money(doc.total)}</td></tr>`).join('')}</tbody></table>${records.length?'':'<p class="fin-empty">No expenses in this date range.</p>'}<div class="fin-totals"><div><span>Expenses</span><b>${records.length}</b></div><div class="fin-grand"><strong>Total expenses</strong><b>${money(gross)}</b></div></div></article>`;
      }
      from.oninput=through.oninput=refresh;print.onclick=()=>printPaper('Expense report '+from.value+' to '+through.value,report.innerHTML);refresh();
    }
    function preview(doc){
      const d=openDialog(doc.number,`<div class="fin-preview">${paper(doc)}</div><div class="modalfoot">${btn('edit','Edit document')}${btn('print','Print / Save PDF','btn primary')}</div>`);
      d.querySelector('[data-fn=edit]').onclick=()=>startForm(doc.type,doc);
      d.querySelector('[data-fn=print]').onclick=()=>printPaper(doc.number,paper(doc));
    }
    render();
    host.onclick=event=>{
      const b=event.target.closest('[data-fn]');if(!b)return;const [action,id]=b.dataset.fn.split(':');
      if(action==='expense-report')expenseReport();
      if(action==='new'&&types[id])startForm(id);
      if(action==='open'){const doc=state.documents.find(d=>String(d.id)===id);if(doc)preview(doc)}
      if(action==='export')exportFile(id,b);
    };
    host.oninput=event=>{
      if(event.target.id==='fin-search'){query=event.target.value;host.querySelector('#fin-records').innerHTML=documentTable()}
      if(event.target.closest('.fin-calc'))quickCalc();
    };
    host.onchange=event=>{
      if(event.target.id==='fin-filter'){filter=event.target.value;host.querySelector('#fin-records').innerHTML=documentTable()}
      if(event.target.closest('.fin-calc'))quickCalc();
    };
  };
})();
