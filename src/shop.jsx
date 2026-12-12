import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { collection, query, orderBy, onSnapshot, doc, setDoc, serverTimestamp } from 'firebase/firestore'
import { db, money, imgsOf, thumbOf, useFullImgs, makeThumb, calcOffers, offerText } from './firebase'
import { downloadPDF, ownerWA } from './receipt'
import './style.css'

const readCache = k => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }
const writeCache = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }

/* ---------- stock helpers ---------- */
const sizeSold = (p, s) => !!s && (p.soldSizes || []).includes(s)
// whole product counts as sold out when admin marked it, or every size is sold out
const isSold = p => !!p.soldOut || (p.sizes?.length > 0 && p.sizes.every(s => sizeSold(p, s)))
const lineSold = l => isSold(l.p) || sizeSold(l.p, l.size)

/* ---------- share ---------- */
const shareUrl = p => `${location.origin}/?p=${encodeURIComponent(p.id)}`
const shareText = p => `${p.name} – ${money(p.price)} | ELORA ✨`
async function copyText(text) {
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true } } catch {}
  try {
    const t = document.createElement('textarea')
    t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
    document.body.appendChild(t); t.focus(); t.select(); t.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy'); t.remove(); return ok
  } catch { return false }
}
const ShareIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" /></svg>
)
const SH_ICONS = {
  whatsapp: <><path d="M3 21l1.65-4.87A9 9 0 1 1 8 19.35L3 21z" /><path d="M9.2 8.8c-.3 1.9 1.7 4.7 4.6 5.5l1.3-1.2-1.9-1-.9.7c-.7-.3-1.5-1.1-1.8-1.8l.7-.9-.9-1.9-1.1.6z" /></>,
  facebook: <path d="M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8.5c0-.3.2-.5.5-.5z" />,
  telegram: <><path d="M21 4 3 11l6 2.5L11.5 20l3-4.5L19 19 21 4z" /><path d="m9 13.5 12-9.5" /></>,
  x: <path d="M4 4l16 16M20 4 4 20" />,
  email: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
  sms: <><path d="M4 5h16v11H9l-5 4V5z" /><path d="M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01" /></>,
  more: <><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></>
}
const ShIcon = ({ n }) => (
  <svg className="shsvg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{SH_ICONS[n]}</svg>
)
// one share menu for every device: copy link + WhatsApp-style options (+ the phone's own share sheet if it has one)
function ShareMenu({ p, onClose }) {
  const url = shareUrl(p), txt = shareText(p), enc = encodeURIComponent
  const [copied, setCopied] = useState(null), inp = useRef(null)
  const links = [
    ['whatsapp', 'WhatsApp', `https://wa.me/?text=${enc(txt + '\n' + url)}`],
    ['facebook', 'Facebook', `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`],
    ['telegram', 'Telegram', `https://t.me/share/url?url=${enc(url)}&text=${enc(txt)}`],
    ['x', 'X (Twitter)', `https://twitter.com/intent/tweet?text=${enc(txt)}&url=${enc(url)}`],
    ['email', 'Email', `mailto:?subject=${enc(p.name + ' – ELORA')}&body=${enc(txt + '\n' + url)}`],
    ['sms', 'SMS', `sms:?&body=${enc(txt + ' ' + url)}`]
  ]
  async function copy() {
    const ok = await copyText(url)
    if (!ok && inp.current) { inp.current.focus(); inp.current.select() }
    setCopied(ok ? 'ok' : 'fail'); setTimeout(() => setCopied(null), 2200)
  }
  async function more() {
    try { await navigator.share({ title: p.name, text: txt, url }) } catch {}
  }
  return (
    <div className="modal" style={{ zIndex: 120 }} onClick={e => { e.stopPropagation(); onClose() }}>
      <div className="box sheet" onClick={e => e.stopPropagation()}>
        <button className="x" onClick={onClose}>✕</button>
        <h3>Share this product</h3>
        <p style={{ fontSize: 13, color: 'var(--mute)', margin: '4px 0 12px' }}>{p.name}</p>
        <div className="linkrow">
          <input ref={inp} readOnly value={url} onFocus={e => e.target.select()} onClick={e => e.target.select()} />
          <button className="btn s" onClick={copy}>{copied === 'ok' ? 'Copied ✓' : 'Copy'}</button>
        </div>
        {copied === 'fail' && <div className="sz" style={{ marginTop: 6 }}>Link is selected – please press Copy / Ctrl+C.</div>}
        <div className="shgrid">
          {links.map(([ic, n, h]) => <a key={n} className="shopt" href={h} target={h.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer" onClick={() => setTimeout(onClose, 200)}><span><ShIcon n={ic} /></span>{n}</a>)}
          {typeof navigator !== 'undefined' && navigator.share && <button className="shopt" onClick={more}><span><ShIcon n="more" /></span>More</button>}
        </div>
      </div>
    </div>
  )
}

/* ---------- photo gallery (swipe, thumbnails, full-screen zoom) ---------- */
function Lightbox({ imgs, start, onClose }) {
  const n = imgs.length, [i, setI] = useState(start), [zoom, setZoom] = useState(false)
  const sx = useRef(null), box = useRef(null)
  const go = d => { setZoom(false); setI(x => (x + d + n) % n) }
  useEffect(() => {
    const h = e => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowLeft') go(-1); if (e.key === 'ArrowRight') go(1) }
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [])
  useEffect(() => { const b = box.current; if (zoom && b) { b.scrollLeft = (b.scrollWidth - b.clientWidth) / 2; b.scrollTop = (b.scrollHeight - b.clientHeight) / 2 } }, [zoom])
  return (
    <div className="lb" onClick={e => e.stopPropagation()}>
      <button className="lbx" onClick={onClose}>✕</button>
      <div className="lbc">{i + 1} / {n}</div>
      <div className={'lbimg' + (zoom ? ' z' : '')} ref={box}
        onPointerDown={e => { sx.current = e.clientX }}
        onPointerUp={e => { const dx = e.clientX - sx.current; if (!zoom && Math.abs(dx) > 50) go(dx < 0 ? 1 : -1); else if (Math.abs(dx) < 8) setZoom(z => !z) }}>
        <img src={imgs[i]} draggable={false} alt="Elora product photo" />
      </div>
      {n > 1 && <><button className="lbn l" onClick={() => go(-1)}>‹</button><button className="lbn r" onClick={() => go(1)}>›</button></>}
      <div className="lbh">{zoom ? 'Tap to zoom out' : 'Tap photo to zoom'}</div>
    </div>
  )
}
function Gallery({ imgs, total = 0 }) {
  const n = imgs.length, [i, setI] = useState(0), [full, setFull] = useState(false)
  const track = useRef(null), strip = useRef(null)
  useEffect(() => { if (i >= n) setI(0) }, [n])
  useEffect(() => { const t = strip.current?.children[i]; t && t.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }) }, [i])
  const goTo = j => { const t = track.current; if (!t) return; const k = (j + n) % n; t.scrollTo({ left: k * t.clientWidth, behavior: 'smooth' }); setI(k) }
  const onScroll = () => { const t = track.current; if (!t || !t.clientWidth) return; const k = Math.round(t.scrollLeft / t.clientWidth); if (k !== i && k >= 0 && k < n) setI(k) }
  return (
    <div className="gal">
      <div className="gwrap">
        <div className="gtrack" ref={track} onScroll={onScroll}>
          {imgs.map((s, j) => <div className="gslide" key={j} onClick={() => setFull(true)}><img src={s} draggable={false} alt="Elora product photo" decoding="async" /></div>)}
        </div>
        {n > 1 && <><button className="gn l" onClick={() => goTo(i - 1)}>‹</button><button className="gn r" onClick={() => goTo(i + 1)}>›</button><span className="gcount">{i + 1} / {n}</span></>}
        {n < total ? <span className="gzoom">⏳ Loading {total - n} more photo{total - n > 1 ? 's' : ''}…</span> : <span className="gzoom">🔍 Tap to zoom</span>}
      </div>
      {n > 1 && <div className="gdots">{imgs.map((_, j) => <i key={j} className={j === i ? 'on' : ''} onClick={() => goTo(j)} />)}</div>}
      {n > 1 && <div className="gthumbs" ref={strip}>{imgs.map((s, j) => <img key={j} src={s} alt="" decoding="async" className={j === i ? 'on' : ''} onClick={() => goTo(j)} />)}</div>}
      {full && <Lightbox imgs={imgs} start={i} onClose={() => setFull(false)} />}
    </div>
  )
}

/* ---------- product detail ---------- */
function ProductModal({ p, onClose, onAdd, onBuy, onToast }) {
  const [size, setSize] = useState(''), [qty, setQty] = useState(1), [menu, setMenu] = useState(false), fullImgs = useFullImgs(p)
  const item = () => {
    if (p.sizes?.length && !size) { alert('Please select a size'); return null }
    return { id: p.id, size, qty }
  }
  const add = () => { if (isSold(p)) return; const it = item(); if (it) { onAdd(it); onClose() } }
  const buy = () => { if (isSold(p)) return; const it = item(); if (it) onBuy(it) }
  return (
    <div className="modal" onClick={onClose}><div className="box sheet" onClick={e => e.stopPropagation()}>
      <button className="x" onClick={onClose}>✕</button>
      <Gallery imgs={fullImgs} total={p.imageCount || 0} />
      <h3 style={{ marginTop: 6 }}>{p.name}</h3>
      <div style={{ color: 'var(--pink2)', fontWeight: 600, fontSize: 18 }}>{money(p.price)}</div>
      {p.desc && <p style={{ fontSize: 13, color: 'var(--mute)', margin: '6px 0' }}>{p.desc}</p>}
      {isSold(p) && <div className="soldnote">😔 Sorry, this item is currently out of stock. Please message us on WhatsApp to ask when it will be back.</div>}
      {!isSold(p) && p.sizes?.length > 0 && <><label>Size *</label>
        <div className="chips">{p.sizes.map(s => <button key={s} disabled={sizeSold(p, s)} className={'chip' + (size === s ? ' on' : '') + (sizeSold(p, s) ? ' soldsize' : '')} onClick={() => setSize(s)}>{s}{sizeSold(p, s) && <small> (sold out)</small>}</button>)}</div></>}
      {!isSold(p) && <><label>Quantity</label>
      <div className="qty"><button onClick={() => setQty(Math.max(1, qty - 1))}>−</button><b>{qty}</b><button onClick={() => setQty(qty + 1)}>+</button></div>
      <div className="row" style={{ marginTop: 16 }}>
        <button className="btn o" onClick={add}>🛒 Add to Cart</button>
        <button className="btn glow" onClick={buy}>⚡ Buy Now</button>
      </div></>}
      <button className="btn o full" style={{ marginTop: 10 }} onClick={() => setMenu(true)}><ShareIcon /> Share this product</button>
    </div>
    {menu && <ShareMenu p={p} onClose={() => setMenu(false)} />}</div>
  )
}

/* ---------- cart drawer ---------- */
function Drawer({ lines, total, off, ready, onClose, onQty, onRemove, onCheckout }) {
  return (
    <div className="dbg" onClick={onClose}><div className="drawer" onClick={e => e.stopPropagation()}>
      <div className="dh"><h3>My Cart 🛒</h3><button className="x2" onClick={onClose}>✕</button></div>
      <div className="dbody">
        {lines.length === 0 ? <div className="empty">Your cart is empty 💖</div> : lines.map(l => (
          <div className="cl" key={l.id + l.size}>
            <img src={thumbOf(l.p)} alt="" />
            <div style={{ flex: 1 }}>
              <b style={{ fontSize: 14 }}>{l.p.name}</b>
              <div className="sz">{l.size ? 'Size: ' + l.size : ''}</div>
              <div style={{ color: 'var(--pink2)', fontSize: 14 }}>{money(l.p.price * l.qty)}</div>
              <div className="qty sm"><button onClick={() => onQty(l, -1)}>−</button><b>{l.qty}</b><button onClick={() => onQty(l, 1)}>+</button></div>
            </div>
            <button className="x2" onClick={() => onRemove(l)}>🗑</button>
          </div>))}
      </div>
      {lines.length > 0 && <div className="df">
        {off.hints.map((h, i) => <div className="hint" key={i}>🎁 {h}</div>)}
        {off.applied.map((a, i) => <div className="applied" key={i}>✓ {a}</div>)}
        <div className="tot sm"><span>Subtotal</span><span>{money(total)}</span></div>
        {off.discount > 0 && <div className="tot sm"><span>Discount</span><span>- {money(off.discount)}</span></div>}
        <div className="tot sm"><span>Delivery</span><span>{!ready ? '…' : off.delivery === 0 ? 'FREE' : money(off.delivery)}</span></div>
        <div className="tot"><span>Total</span><b>{ready ? money(total - off.discount + off.delivery) : '…'}</b></div>
        <button className="btn full" disabled={!ready} onClick={onCheckout}>Checkout</button></div>}
    </div></div>
  )
}

/* ---------- checkout ---------- */
const blank = { name: '', address: '', phone1: '', phone2: '', town: '', note: '', gift: false, giftMsg: '' }
function deliveryWindow(from = new Date()) {
  const start = new Date(from), end = new Date(from)
  start.setHours(0, 0, 0, 0); end.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() + 3); end.setDate(end.getDate() + 4)
  const format = date => date.toLocaleDateString('en-LK', { day: 'numeric', month: 'short', year: 'numeric' })
  return `${format(start)} – ${format(end)}`
}
function Checkout({ lines, total, off, ready, giftPrice, onClose, onDone }) {
  const [f, setF] = useState(blank), [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const orderNo = useRef('ELR-' + Date.now().toString().slice(-8) + Math.floor(Math.random() * 90 + 10))
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const fee = f.gift ? giftPrice : 0, grand = total - off.discount + off.delivery + fee
  const estimatedDelivery = deliveryWindow()
  async function submit() {
    if (sending.current || !ready) return
    if (!f.name.trim() || !f.address.trim() || !f.phone1.trim() || !f.phone2.trim() || !f.town.trim()) return alert('Please fill in all required fields')
    sending.current = true; setBusy(true)
    const placedAt = new Date()
    try {
      const items = await Promise.all(lines.map(async l => ({ id: l.id, name: l.p.name, price: Number(l.p.price), size: l.size || '', qty: l.qty, image: l.p.thumb || await makeThumb(imgsOf(l.p)[0]) })))
      const order = { orderNo: orderNo.current, name: f.name.trim(), address: f.address.trim(), phone1: f.phone1.trim(), phone2: f.phone2.trim(), town: f.town.trim(), note: f.note.trim(), giftBox: f.gift, giftFee: fee, giftMsg: f.gift ? f.giftMsg.trim() : '', items, subtotal: total, discount: off.discount, offers: off.applied, delivery: off.delivery, estimatedDelivery: deliveryWindow(placedAt), total: grand, status: 'Pending' }
      await setDoc(doc(db, 'orders', order.orderNo), { ...order, createdAt: serverTimestamp() })
      onDone({ ...order, date: placedAt.toLocaleString() })
    } catch (e) { console.error(e); alert('Could not place your order. Please try again.'); sending.current = false; setBusy(false) }
  }
  return (
    <div className="modal"><div className="box sheet">
      <h3>Checkout</h3>
      <div className="sum">{lines.map(l => <div key={l.id + l.size}><span>{l.p.name}{l.size && ` (${l.size})`} × {l.qty}</span><span>{money(l.p.price * l.qty)}</span></div>)}
        <div><span>Subtotal</span><span>{money(total)}</span></div>
        {off.discount > 0 && <div><span>Discount</span><span>- {money(off.discount)}</span></div>}
        <div><span>Delivery</span><span>{!ready ? '…' : off.delivery === 0 ? 'FREE 🎉' : money(off.delivery)}</span></div>
        {f.gift && <div><span>🎁 Gift box</span><span>{fee === 0 ? 'FREE' : money(fee)}</span></div>}
        <div className="tot"><span>Total</span><b>{ready ? money(grand) : '…'}</b></div></div>
      <div className="delivery-estimate" role="note">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
        <span><b>Estimated delivery</b><strong>{estimatedDelivery}</strong><small>Calculated for 3–4 days after placing your order</small></span>
      </div>
      <label>Full Name *</label><input value={f.name} onChange={set('name')} />
      <label>Address *</label><textarea rows="2" value={f.address} onChange={set('address')} />
      <div className="row">
        <div><label>Phone Number 1 *</label><input type="tel" value={f.phone1} onChange={set('phone1')} /></div>
        <div><label>Phone Number 2 *</label><input type="tel" value={f.phone2} onChange={set('phone2')} /></div>
      </div>
      <label>Nearest Town *</label><input value={f.town} onChange={set('town')} />
      <label>Notes (optional)</label><input value={f.note} onChange={set('note')} />
      <label className={'gift' + (f.gift ? ' on' : '')}>
        <input type="checkbox" checked={f.gift} onChange={e => setF({ ...f, gift: e.target.checked })} />
        <span className="ck">✓</span>
        <span className="gt">🎁 Pack this order in a gift box <em className="gp">{giftPrice > 0 ? '+ ' + money(giftPrice) : 'FREE'}</em><small>We'll wrap it beautifully for you</small></span>
      </label>
      {f.gift && <input style={{ marginTop: 8 }} maxLength={120} placeholder="Gift message (optional) – e.g. Happy Birthday!" value={f.giftMsg} onChange={set('giftMsg')} />}
      <div className="row" style={{ marginTop: 18 }}>
        <button className="btn o" onClick={onClose}>Back</button>
        <button className="btn" disabled={busy || !ready} onClick={submit}>{busy ? 'Please wait…' : 'Confirm Order'}</button>
      </div>
    </div></div>
  )
}

function Done({ order, onClose }) {
  useEffect(() => { downloadPDF(order) }, [])  // WhatsApp opens only from the button (auto window.open is blocked by phone browsers)
  return (
    <div className="modal"><div className="box" style={{ textAlign: 'center' }}>
      <h3>🎉 Order Placed!</h3>
      <p style={{ color: 'var(--mute)', fontSize: 14, marginBottom: 8 }}>Order No: {order.orderNo}. Your receipt has been downloaded. Please send it to us on WhatsApp.</p>
      <p className="done-delivery">Estimated delivery: <b>{order.estimatedDelivery}</b></p>
      <button className="btn full" onClick={() => downloadPDF(order)}>⬇ Download Receipt (PDF)</button>
      <button className="btn g full" style={{ marginTop: 10 }} onClick={() => window.open(ownerWA(order), '_blank')}>Send on WhatsApp</button>
      <button className="btn o full" style={{ marginTop: 10 }} onClick={onClose}>Close</button>
    </div></div>
  )
}

/* ---------- glowing butterfly + magic background ---------- */
const WING = (
  <>
    <path className="w" d="M-4,-6 C-18,-62 -82,-72 -96,-46 C-106,-26 -72,-2 -8,4 Z" />
    <path className="w" d="M-6,6 C-52,6 -88,30 -72,56 C-60,72 -24,56 -4,14 Z" />
    <path className="vn" d="M-6,-2 C-30,-30 -60,-45 -88,-44 M-6,0 C-35,-14 -65,-20 -98,-34 M-6,2 C-35,10 -70,12 -90,5 M-6,8 C-30,22 -50,38 -68,52 M-6,10 C-25,25 -30,38 -30,50" />
  </>
)
// 3D wing flap: each wing hinges at the body and rotates on the Y axis
const Butterfly = () => (
  <div className="bfo"><div className="bfly">
    <svg className="wg l" viewBox="0 0 100 140" aria-hidden="true"><g transform="translate(100 70)">{WING}</g></svg>
    <svg className="wg r" viewBox="0 0 100 140" aria-hidden="true"><g transform="translate(0 70) scale(-1 1)">{WING}</g></svg>
    <svg className="bd" viewBox="0 0 40 140" aria-hidden="true">
      <ellipse className="body" cx="20" cy="70" rx="3.2" ry="26" />
      <path className="vn" d="M19,46 C12,30 4,24 -6,22 M21,46 C28,30 36,24 46,22" />
    </svg>
  </div></div>
)
const RIB = ['M-40,780 C120,640 -60,470 130,340 S330,180 440,40', 'M440,760 C250,640 420,480 230,360 S30,230 -40,80', 'M-40,520 C80,430 40,300 170,220 S330,150 440,200', 'M440,420 C330,350 360,250 250,190 S90,120 -40,160', 'M-40,300 C60,250 110,330 200,260 S340,60 440,120']
const SP = Array.from({ length: 28 }, () => ({ x: Math.random() * 100, y: Math.random() * 100, s: 1 + Math.random() * 2.5, d: Math.random() * 5, t: 2 + Math.random() * 4 }))
const Bg = () => (
  <div className="bg" aria-hidden="true">
    <svg className="rib" viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice">
      <defs><linearGradient id="rg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff8fa6" stopOpacity="0" /><stop offset=".5" stopColor="#ffb3d6" /><stop offset="1" stopColor="#ff8fa6" stopOpacity="0" /></linearGradient></defs>
      {RIB.map((d, i) => <g key={i}><path d={d} className="r0" /><path d={d} className="r1" style={{ animationDelay: -i * 2 + 's', animationDuration: 8 + i * 2 + 's' }} /></g>)}
    </svg>
    {SP.map((a, i) => <span key={i} className="sp" style={{ left: a.x + '%', top: a.y + '%', width: a.s, height: a.s, '--d': a.d + 's', '--t': a.t + 's' }} />)}
  </div>
)
const BF = Array.from({ length: 5 }, (_, i) => ({ l: (i * 19 + 8) % 90, d: i * 3.2, t: 17 + (i % 3) * 4, s: 14 + (i % 3) * 6, x: (i % 2 ? 1 : -1) * (50 + i * 9) }))
const Butterflies = () => (
  <div className="bfs" aria-hidden="true">{BF.map((b, i) => (
    <span key={i} className="bf" style={{ left: b.l + '%', '--d': b.d + 's', '--t': b.t + 's', '--s': b.s + 'px', '--x': b.x + 'px' }}><Butterfly /></span>))}</div>
)

/* ---------- category / gender filter chips ---------- */
const ICONS = [[/shoe|sandal|heel|slipper|boot|sneaker/i, 'shoe'], [/perfume|scent|fragrance|cologne|attar/i, 'perfume'], [/belt/i, 'belt'], [/dress|frock|gown/i, 'dress'], [/top|shirt|blouse|tee/i, 'top'], [/bag|purse|handbag/i, 'bag'], [/watch/i, 'watch'], [/jewel|ring|necklace|earring|bracelet/i, 'jewel'], [/sunglass|glass/i, 'sunglasses'], [/cap|hat/i, 'cap'], [/saree|sari/i, 'saree'], [/pant|trouser|jean|short/i, 'pants'], [/access/i, 'sparkle']]
const iconOf = n => (ICONS.find(([r]) => r.test(n)) || [0, 'bag'])[1]
const ICON_SHAPES = {
  shoe: <><path d="M3 15.5c2.4 0 4.1-1.6 5-4.5l.5-2 3.2 2.8c1.4 1.2 3.1 1.8 5 2l2.2.3A2.1 2.1 0 0 1 21 16.2V19H4a2 2 0 0 1-2-2v-.2c0-.7.4-1.3 1-1.3Z" /><path d="M7.5 13.5h2M11 15h2M3 19h18" /></>,
  perfume: <><path d="M9 3h6v3H9zM10 6v2H8v3l-2 2v8h12v-8l-2-2V8h-2V6" /><path d="M9 14h6M10 17h4" /></>,
  belt: <><path d="M3 8h18v8H3z" /><rect x="9" y="9.5" width="6" height="5" rx="1" /><path d="M17 12h1" /></>,
  dress: <><path d="M9 3h6l1 5 4 13H4L8 8l1-5Z" /><path d="M9 3c0 2 1 3 3 3s3-1 3-3M7 14h10" /></>,
  top: <><path d="m8 4 4 2 4-2 6 4-3 5-3-2v10H8V11l-3 2-3-5 6-4Z" /><path d="M9 4c0 1.5 1 2.5 3 2.5S15 5.5 15 4" /></>,
  bag: <><path d="M5 9h14l1 12H4L5 9Z" /><path d="M9 9V7a3 3 0 0 1 6 0v2" /></>,
  watch: <><path d="M9 3h6l1 4H8l1-4ZM8 17h8l-1 4H9l-1-4Z" /><circle cx="12" cy="12" r="5" /><path d="M12 9v3l2 1" /></>,
  jewel: <><path d="m4 9 4-5h8l4 5-8 11L4 9Z" /><path d="M4 9h16M8 4l4 16 4-16M8 4l4 5 4-5" /></>,
  sunglasses: <><path d="M3 10h2l1 7a3 3 0 0 0 3 2h1a3 3 0 0 0 3-3v-3h-1M21 10h-2l-1 7a3 3 0 0 1-3 2h-1a3 3 0 0 1-3-3v-3h1M3 10l1-3h6l2 3 2-3h6l1 3" /></>,
  cap: <><path d="M4 14a8 8 0 0 1 16 0v1H4v-1Z" /><path d="M4 15c-1.5 0-2 1-2 2s2 2 6 2h8c4 0 6-1 6-2s-1-2-3-2M12 6v4" /></>,
  saree: <><path d="M7 3h10l-1 5 4 13H4L8 8 7 3Z" /><path d="M8 8c2 2 5 3 8 3M6 15h12M9 18h6" /></>,
  pants: <><path d="M6 3h12l2 18h-6l-2-9-2 9H4L6 3Z" /><path d="M6 7h12" /></>,
  sparkle: <><path d="m12 2 1.8 6.2L20 10l-6.2 1.8L12 18l-1.8-6.2L4 10l6.2-1.8L12 2Z" /><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" /></>
}
const CategoryIcon = ({ name }) => (
  <svg className="category-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {ICON_SHAPES[name] || ICON_SHAPES.bag}
  </svg>
)
const Chips = ({ items, value, onPick, cls = '' }) => (
  <div className={'fbar ' + cls}>{items.map((c, i) => (
    <button key={c.key} className={'fchip' + (value === c.key ? ' on' : '')} style={{ '--i': i }} onClick={() => onPick(c.key)}>
      <span className="ic">{c.icon}</span><span>{c.label}</span>
    </button>))}</div>
)
const CategoryMenu = ({ items, value, onPick }) => {
  const selected = items.find(item => item.key === value) || items[0]
  return (
    <details className="category-menu">
      <summary aria-label={`Categories: ${selected.label}`}>
        <span className="category-menu-icon"><CategoryIcon name={selected.icon} /></span>
        <span className="category-menu-copy"><small>SHOP BY CATEGORY</small><b>{selected.label}</b></span>
        <span className="category-menu-arrow" aria-hidden="true">⌄</span>
      </summary>
      <div className="category-menu-panel" role="group" aria-label="Product categories">
        {items.map(item => (
          <button key={item.key} type="button" className={'category-menu-item' + (value === item.key ? ' on' : '')}
            aria-pressed={value === item.key}
            onClick={event => { onPick(item.key); event.currentTarget.closest('details').open = false }}>
            <span className="category-menu-item-icon"><CategoryIcon name={item.icon} /></span><span>{item.label}</span>
          </button>
        ))}
      </div>
    </details>
  )
}

/* ---------- offer coupons (home page) ---------- */
function OfferCards({ offers }) {
  const act = offers.filter(o => o.active !== false)
  if (!act.length) return null
  const rs = n => 'Rs. ' + Number(n).toLocaleString('en-LK')
  return (
    <section className="ocs">
      <div className="ochead"><span>🎁</span><h2>Special Offers</h2><p>Applied automatically at checkout ✨</p></div>
      <div className="ocgrid">{act.map((o, i) => {
        const free = o.type === 'freeDelivery'
        const need = [o.minQty && `Buy ${o.minQty} or more items`, o.minTotal && `Spend ${rs(o.minTotal)} or more`].filter(Boolean)
        return (
          <div className="cp rise" key={o.id || i} style={{ animationDelay: i * 100 + 'ms' }}>
            <div className="cps">{free ? <><b>FREE</b><small>DELIVERY</small></> : <><b>{o.percent}%</b><small>OFF</small></>}</div>
            <div className="cpb">
              <div className="cpw">{free ? '🚚 Free delivery' : '🏷️ Discount'}</div>
              <div className="cpn">{need.length ? need.join(' + ') : 'On every order'}</div>
              {o.title && <div className="cpt">{o.title}</div>}
            </div>
          </div>)
      })}</div>
    </section>
  )
}

/* ---------- app ---------- */
/* ---------- SEO: product structured data for Google ---------- */
function useSeo(products) {
  useEffect(() => {
    if (!products || !products.length) return
    const items = products.slice(0, 100).map((p, i) => {
      const img = thumbOf(p)
      return {
        '@type': 'ListItem', position: i + 1,
        item: {
          '@type': 'Product', name: p.name,
          ...(p.desc ? { description: p.desc } : { description: `${p.name} - ${p.category || 'fashion'} at Elora Sri Lanka` }),
          ...(p.category ? { category: p.category } : {}),
          ...(img && !img.startsWith('data:') ? { image: img } : {}),
          brand: { '@type': 'Brand', name: 'Elora' },
          url: `https://elora.web.lk/?p=${encodeURIComponent(p.id)}`,
          offers: { '@type': 'Offer', priceCurrency: 'LKR', price: String(Number(p.price) || 0), availability: isSold(p) ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock', url: `https://elora.web.lk/?p=${encodeURIComponent(p.id)}` }
        }
      }
    })
    let el = document.getElementById('ld-products')
    if (!el) { el = document.createElement('script'); el.type = 'application/ld+json'; el.id = 'ld-products'; document.head.appendChild(el) }
    el.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'ItemList', name: 'Elora Collection', itemListElement: items })
  }, [products])
  // shared product link -> product specific title
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('p')
    const hit = id && (products || []).find(x => x.id === id)
    if (hit) document.title = `${hit.name} - ${money(hit.price)} | Elora Sri Lanka`
  }, [products])
}
function App() {
  const [products, setProducts] = useState(null), [minT, setMinT] = useState(false)
  const [cart, setCart] = useState(() => { try { return JSON.parse(localStorage.getItem('elora_cart')) || [] } catch { return [] } })
  const [view, setView] = useState(null), [drawer, setDrawer] = useState(false), [checkout, setCheckout] = useState(false)
  const [done, setDone] = useState(null), [toast, setToast] = useState('')
  const [buy, setBuy] = useState(null), [q, setQ] = useState(''), [delivery, setDelivery] = useState(() => readCache('elora_delivery')), [offers, setOffers] = useState(() => readCache('elora_offers')), [giftPrice, setGiftPrice] = useState(() => readCache('elora_gift'))
  const [shareP, setShareP] = useState(null)
  const [cats, setCats] = useState([]), [gender, setGender] = useState('All'), [cat, setCat] = useState('All')

  useEffect(() => { const t = setTimeout(() => setMinT(true), 1500); return () => clearTimeout(t) }, [])
  useEffect(() => onSnapshot(doc(db, 'settings', 'shop'), s => { const v = Number(s.data()?.delivery); const d = s.exists() && Number.isFinite(v) ? v : 450; setDelivery(d); writeCache('elora_delivery', d); const g = Number(s.data()?.giftPrice), gp = Number.isFinite(g) && g >= 0 ? g : 0; setGiftPrice(gp); writeCache('elora_gift', gp) }, () => { setDelivery(d => d ?? 450); setGiftPrice(g => g ?? 0) }), [])
  useEffect(() => onSnapshot(collection(db, 'offers'), s => { const l = s.docs.map(d => { const { createdAt, ...r } = d.data(); return { id: d.id, ...r } }); setOffers(l); writeCache('elora_offers', l) }, () => setOffers(o => o ?? [])), [])
  useEffect(() => onSnapshot(collection(db, 'categories'), s => setCats(s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0))), () => {}), [])
  useEffect(() => { try { localStorage.setItem('elora_cart', JSON.stringify(cart)) } catch {} }, [cart])
  useEffect(() => onSnapshot(query(collection(db, 'products'), orderBy('createdAt', 'desc')),
    s => setProducts(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => { console.error(e); setProducts([]) }), [])

  useSeo(products)
  const flash = m => { setToast(m); setTimeout(() => setToast(''), 1800) }
  // opened from a shared link (?p=productId) -> show that product straight away
  const deepDone = useRef(false)
  useEffect(() => {
    if (deepDone.current || !products) return
    const id = new URLSearchParams(location.search).get('p')
    if (!id) { deepDone.current = true; return }
    deepDone.current = true
    const hit = products.find(x => x.id === id)
    if (hit) setView(hit); else flash('Sorry, this product is no longer available')
  }, [products])

  const ready = delivery !== null && offers !== null && giftPrice !== null
  const offs = offers || [], dlv = delivery ?? 450
  const lines = cart.map(c => ({ ...c, p: (products || []).find(x => x.id === c.id) })).filter(l => l.p && !lineSold(l))
  const total = lines.reduce((s, l) => s + l.p.price * l.qty, 0), count = lines.reduce((s, l) => s + l.qty, 0)
  const chk = buy ? [{ ...buy, p: (products || []).find(x => x.id === buy.id) }].filter(l => l.p && !lineSold(l)) : lines
  const chkTotal = chk.reduce((s, l) => s + l.p.price * l.qty, 0)
  const dOff = calcOffers(offs, count, total, dlv)
  const cOff = calcOffers(offs, chk.reduce((s, l) => s + l.qty, 0), chkTotal, dlv)
  const shown = (products || []).filter(p =>
    (p.name + ' ' + (p.desc || '')).toLowerCase().includes(q.trim().toLowerCase()) &&
    (cat === 'All' || p.category === cat) &&
    (gender === 'All' || (p.gender || 'Unisex') === gender || (p.gender || 'Unisex') === 'Unisex'))
  const same = (a, b) => a.id === b.id && a.size === b.size

  function add(it) {
    setCart(c => c.some(x => same(x, it)) ? c.map(x => same(x, it) ? { ...x, qty: x.qty + it.qty } : x) : [...c, it])
    setToast('Added to cart ✓'); setTimeout(() => setToast(''), 1800)
  }

  return (
    <>
      <div className={'splash' + (products !== null && ready && minT ? ' hide' : '')}>
        <img src="/logo.jpeg" alt="ELORA" /><div className="bar"><i /></div><small>Loading your style…</small>
      </div>
      <header>
        <a href="/" className="logo"><img src="/logo.jpeg" alt="" onError={e => e.target.style.display = 'none'} />E<span>L</span>ORA</a>
        <button className="cartbtn" onClick={() => setDrawer(true)}>🛒{count > 0 && <i>{count}</i>}</button>
      </header>
      <Bg /><Butterflies />
      <div className="hero"><div className="herob"><Butterfly /></div><h1>Be Your Own <em>Queen</em></h1><p>ELORA Sri Lanka – Clothing, fashion &amp; perfumes for men and women ✨</p></div>
      <div className="wrap">
        <OfferCards offers={offs} />
        <h2 className="t">Our Collection</h2>
        <div className="search"><span>🔍</span><input placeholder="Search dresses, tops, sarees…" value={q} onChange={e => setQ(e.target.value)} />{q && <button onClick={() => setQ('')}>✕</button>}</div>
        <Chips cls="g" value={gender} onPick={setGender} items={[{ key: 'All', label: 'All', icon: '✨' }, { key: 'Men', label: 'Men', icon: '👔' }, { key: 'Women', label: 'Women', icon: '👗' }]} />
        {cats.length > 0 && <CategoryMenu value={cat} onPick={setCat} items={[{ key: 'All', label: 'All Categories', icon: '🛍️' }, ...cats.map(c => ({ key: c.name, label: c.name, icon: iconOf(c.name) }))]} />}
        {products === null ? <div className="empty">Loading…</div> :
          products.length === 0 ? <div className="empty">No products yet.</div> :
          shown.length === 0 ? <div className="empty">No products found 🦋</div> :
          <div className="grid">{shown.map((p, i) => (
            <div className={'card rise' + (isSold(p) ? ' sold' : '')} key={p.id} style={{ animationDelay: Math.min(i, 10) * 70 + 'ms' }}>
              <div className="imgw" onClick={() => setView(p)}><img src={thumbOf(p)} alt={p.name + (p.category ? ' - ' + p.category : '') + ' | Elora Sri Lanka'} loading="lazy" />{isSold(p) && <span className="soldtag">OUT OF STOCK</span>}
                <button className="shbtn" aria-label={'Share ' + p.name} onClick={e => { e.stopPropagation(); setShareP(p) }}><ShareIcon /></button></div>
              <div className="b"><h3>{p.name}</h3>{p.category && <div className="sz">{p.category}{p.gender && p.gender !== 'Unisex' ? ' • ' + p.gender : ''}</div>}<div className="p">{money(p.price)}</div>
                {p.sizes?.length > 0 && <div className="sz">Sizes: {p.sizes.join(' • ')}</div>}
                <button className="btn full" onClick={() => setView(p)}>{isSold(p) ? 'View (Out of Stock)' : 'View & Add'}</button></div></div>))}</div>}
        <section className="service-info" aria-labelledby="service-info-title">
          <h2 className="t" id="service-info-title">Delivery & Returns</h2>
          <div className="service-grid">
            <article className="service-card">
              <span className="service-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h11v12H3zM14 10h4l3 3v5h-7" /><circle cx="7.5" cy="18" r="2" /><circle cx="18" cy="18" r="2" /><path d="M17 10v3h4" /></svg></span>
              <div><h3>Delivery</h3><p>Delivery fee is shown at checkout. Your estimated delivery date is calculated automatically for 3–4 days after you place your order. We’ll confirm your delivery area on WhatsApp.</p></div>
            </article>
            <article className="service-card">
              <span className="service-icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11a9 9 0 1 1 2.6 6.4" /><path d="M3 4v7h7M12 7v5l3 2" /></svg></span>
              <div><h3>Returns & Exchanges</h3><p>If you need a return or exchange, please contact us on WhatsApp before sending the item back. We’ll confirm whether it’s eligible.</p></div>
            </article>
          </div>
        </section>
      </div>
      <footer>© ELORA • WhatsApp: 0774071805</footer>
      {view && <ProductModal p={view} onToast={flash} onClose={() => { setView(null); if (location.search) history.replaceState(null, '', location.pathname) }} onAdd={add} onBuy={it => { setView(null); setBuy(it); setCheckout(true) }} />}
      {drawer && <Drawer lines={lines} total={total} off={dOff} ready={ready} onClose={() => setDrawer(false)}
        onQty={(l, d) => setCart(c => c.map(x => same(x, l) ? { ...x, qty: Math.max(1, x.qty + d) } : x))}
        onRemove={l => setCart(c => c.filter(x => !same(x, l)))} onCheckout={() => { setDrawer(false); setCheckout(true) }} />}
      {checkout && <Checkout lines={chk} total={chkTotal} off={cOff} ready={ready} giftPrice={giftPrice ?? 0} onClose={() => { setCheckout(false); setBuy(null) }} onDone={o => { setCheckout(false); if (!buy) setCart([]); setBuy(null); setDone(o) }} />}
      {shareP && <ShareMenu p={shareP} onClose={() => setShareP(null)} />}
      {done && <Done order={done} onClose={() => setDone(null)} />}
      {toast && <div className="toast">{toast}</div>}
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
