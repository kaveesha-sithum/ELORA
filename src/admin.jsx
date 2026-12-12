import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { arrayUnion, arrayRemove, collection, query, orderBy, limit, onSnapshot, addDoc, setDoc, getDoc, getDocs, writeBatch, deleteField, updateDoc, deleteDoc, doc, serverTimestamp } from 'firebase/firestore'
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { db, auth, money, imgsOf, thumbOf, makeThumb, itemsOf, offerText, MAX_PHOTOS } from './firebase'
import { downloadPDF } from './receipt'
import './style.css'

const STATUS = ['Pending', 'Confirmed', 'Shipped', 'Delivered', 'Cancelled']
const useList = (name, max = 0) => {
  const [l, setL] = useState([])
  useEffect(() => onSnapshot(query(collection(db, name), orderBy('createdAt', 'desc'), ...(max ? [limit(max)] : [])),
    s => setL(s.docs.map(d => ({ id: d.id, ...d.data() }))), console.error), [max])
  return l
}

function Login() {
  const [e, setE] = useState(''), [p, setP] = useState('')
  const go = () => signInWithEmailAndPassword(auth, e.trim(), p).catch(() => alert('Incorrect email or password'))
  return (
    <div className="box" style={{ margin: '40px auto' }}>
      <h3>Admin Login</h3>
      <label>Email</label><input type="email" value={e} onChange={x => setE(x.target.value)} />
      <label>Password</label><input type="password" value={p} onChange={x => setP(x.target.value)} onKeyDown={x => x.key === 'Enter' && go()} />
      <button className="btn full" style={{ marginTop: 16 }} onClick={go}>Login</button>
    </div>
  )
}

function Orders() {
  const [max, setMax] = useState(30), orders = useList('orders', max)
  const date = o => o.createdAt ? o.createdAt.toDate().toLocaleString() : ''
  const wa = o => {
    let n = o.phone1.replace(/\D/g, ''); if (n.startsWith('0')) n = '94' + n.slice(1)
    window.open(`https://wa.me/${n}?text=${encodeURIComponent(`Hello ${o.name}, your ELORA order ${o.orderNo} is now ${o.status}. Thank you! 💖`)}`, '_blank')
  }
  if (!orders.length) return <div className="empty">No orders yet.</div>
  return <>{orders.map(o => (
    <div className="ord" key={o.id}>
      <div className="i">
        <b>{o.orderNo}</b> <span className="badge">{o.status}</span><br />
        <b>Name:</b> {o.name}<br /><b>Address:</b> {o.address}<br />
        <b>Phone:</b> {o.phone1} / {o.phone2}<br /><b>Town:</b> {o.town}<br />
        <div className="items">{itemsOf(o).map((it, i) => (
          <div className="it" key={i}><img src={it.image} alt="" />
            <div><b>{it.name}</b><br />{it.size && `Size: ${it.size} • `}Qty: {it.qty} • {money(it.price)}</div></div>))}</div>
        {o.note && <><b>Note:</b> {o.note}<br /></>}
        {o.giftBox && <div className="giftbadge">🎁 GIFT BOX{o.giftFee > 0 ? ` (+ ${money(o.giftFee)})` : ''}{o.giftMsg ? ` – “${o.giftMsg}”` : ''}</div>}
        {o.discount > 0 && <><b>Discount:</b> - {money(o.discount)}{o.offers?.length ? ` (${o.offers.join(', ')})` : ''}<br /></>}
        {o.delivery != null && <><b>Delivery:</b> {o.delivery === 0 ? 'FREE' : money(o.delivery)}<br /></>}
        {o.estimatedDelivery && <><b>Estimated delivery:</b> {o.estimatedDelivery}<br /></>}
        <b>Total:</b> {money(o.total)}<br /><small style={{ color: 'var(--mute)' }}>{date(o)}</small>
        <div className="acts">
          <select value={o.status} onChange={e => updateDoc(doc(db, 'orders', o.id), { status: e.target.value })}>
            {STATUS.map(s => <option key={s}>{s}</option>)}</select>
          <button className="btn g s" onClick={() => wa(o)}>WhatsApp</button>
          <button className="btn o s" onClick={() => downloadPDF({ ...o, date: date(o) })}>PDF</button>
          <button className="btn r s" onClick={() => confirm('Delete this order?') && deleteDoc(doc(db, 'orders', o.id))}>Delete</button>
        </div>
      </div></div>))}
    {orders.length >= max && <button className="btn o full" onClick={() => setMax(m => m + 30)}>Load older orders</button>}</>
}

function Settings() {
  const [d, setD] = useState(''), [g, setG] = useState(''), [saved, setSaved] = useState(false)
  useEffect(() => onSnapshot(doc(db, 'settings', 'shop'), s => { const v = s.data()?.delivery, w = s.data()?.giftPrice; setD(v != null ? String(v) : '450'); setG(w != null ? String(w) : '0') }, () => { setD('450'); setG('0') }), [])
  async function save() {
    const n = Number(d), m = Number(g)
    if (d === '' || !(n >= 0)) return alert('Enter a valid delivery charge')
    if (g === '' || !(m >= 0)) return alert('Enter a valid gift box price (0 = free)')
    try { await setDoc(doc(db, 'settings', 'shop'), { delivery: n, giftPrice: m }, { merge: true }); setSaved(true); setTimeout(() => setSaved(false), 2000) }
    catch (e) { console.error(e); alert('Could not save. Please check your Firestore rules for "settings".') }
  }
  return (
    <div className="box" style={{ margin: 0 }}>
      <h3>Shop Settings</h3>
      <label>Delivery charge per order (Rs.)</label>
      <input type="number" min="0" value={d} onChange={e => setD(e.target.value)} />
      <label>🎁 Gift box price (Rs.) — enter 0 for free</label>
      <input type="number" min="0" value={g} onChange={e => setG(e.target.value)} />
      <small style={{ color: '#7a5a60' }}>Added once per order when the customer ticks "gift box". Stays the same until you change it here.</small>
      <button className="btn full" style={{ marginTop: 16 }} onClick={save}>Save</button>
      {saved && <p style={{ marginTop: 10, color: '#2e7d32' }}>✓ Saved. The shop now uses these prices.</p>}
    </div>
  )
}

function OfferForm({ o, onClose }) {
  const [f, setF] = useState(o || { type: 'freeDelivery', minQty: 5, minTotal: '', percent: 10, title: '', active: true })
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const [busy, setBusy] = useState(false), lock = useRef(false), newId = useRef(doc(collection(db, 'offers')).id)
  async function save() {
    if (lock.current) return
    const data = { type: f.type, minQty: Number(f.minQty) || 0, minTotal: Number(f.minTotal) || 0, percent: f.type === 'percent' ? Number(f.percent) || 0 : 0, title: (f.title || '').trim(), active: f.active !== false }
    if (f.type === 'percent' && !(data.percent >= 1 && data.percent <= 90)) return alert('Enter a discount between 1% and 90%')
    lock.current = true; setBusy(true)   // double-click guard
    try {
      if (o?.id) await updateDoc(doc(db, 'offers', o.id), data)
      else await setDoc(doc(db, 'offers', newId.current), { ...data, createdAt: serverTimestamp() }) // same ID = never duplicates
      onClose()
    } catch (e) { console.error(e); lock.current = false; setBusy(false); alert('Could not save. Please check your Firestore rules for "offers".') }
  }
  return (
    <div className="modal"><div className="box">
      <h3>{o?.id ? 'Edit' : 'New'} Offer</h3>
      <label>Offer type</label>
      <select value={f.type} onChange={set('type')}><option value="freeDelivery">Free delivery</option><option value="percent">Percentage discount</option></select>
      {f.type === 'percent' && <><label>Discount (%)</label><input type="number" min="1" max="90" value={f.percent} onChange={set('percent')} /></>}
      <label>Minimum number of items (leave empty for none)</label><input type="number" min="0" value={f.minQty} onChange={set('minQty')} placeholder="e.g. 5" />
      <label>Minimum order amount in Rs. (leave empty for none)</label><input type="number" min="0" value={f.minTotal} onChange={set('minTotal')} placeholder="e.g. 5000" />
      <label>Custom title (optional)</label><input value={f.title} onChange={set('title')} placeholder="e.g. Buy 5 dresses, get free delivery!" />
      <label>Status</label>
      <select value={f.active === false ? 'off' : 'on'} onChange={e => setF({ ...f, active: e.target.value === 'on' })}><option value="on">Active</option><option value="off">Paused</option></select>
      <p style={{ fontSize: 12, color: '#7a5a60', marginTop: 10 }}>Preview: {f.title.trim() || offerText({ ...f, minQty: Number(f.minQty) || 0, minTotal: Number(f.minTotal) || 0, percent: Number(f.percent) || 0 })}</p>
      <div className="row" style={{ marginTop: 16 }}><button className="btn o" onClick={onClose}>Cancel</button><button className="btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></div>
    </div></div>
  )
}

function Offers() {
  const list = useList('offers'), [edit, setEdit] = useState(null)
  return (
    <>
      <button className="btn" onClick={() => setEdit({})}>+ Add New Offer</button>
      <div style={{ marginTop: 18 }}>
        {list.length === 0 && <div className="empty">No offers yet. Example: 5 items or more = free delivery.</div>}
        {list.map(o => (
          <div className="ord" key={o.id}><div className="i">
            <b>{o.title || offerText(o)}</b> <span className="badge">{o.active === false ? 'Paused' : 'Active'}</span><br />
            <small style={{ color: '#7a5a60' }}>{o.title ? offerText(o) : ''}</small>
            <div className="acts">
              <button className="btn s" onClick={() => setEdit(o)}>Edit</button>
              <button className="btn o s" onClick={() => updateDoc(doc(db, 'offers', o.id), { active: o.active === false })}>{o.active === false ? 'Activate' : 'Pause'}</button>
              <button className="btn r s" onClick={() => confirm('Delete this offer?') && deleteDoc(doc(db, 'offers', o.id))}>Delete</button>
            </div></div></div>))}
      </div>
      {edit && <OfferForm o={edit.id ? edit : null} onClose={() => setEdit(null)} />}
    </>
  )
}

const DEFAULT_CATS = ['Shoes', 'Perfume', 'Belts', 'Dresses', 'Tops', 'Bags', 'Watches', 'Accessories']
function Categories() {
  const list = useList('categories'), [name, setName] = useState(''), [busy, setBusy] = useState(false)
  async function add(n) {
    n = n.trim(); if (!n) return
    if (list.some(c => c.name.toLowerCase() === n.toLowerCase())) return alert('This category already exists')
    await setDoc(doc(collection(db, 'categories')), { name: n, createdAt: serverTimestamp() })
  }
  async function addOne() {
    if (busy) return; setBusy(true)
    try { await add(name); setName('') } catch (e) { console.error(e); alert('Could not save. Please check your Firestore rules for "categories".') }
    setBusy(false)
  }
  async function addDefaults() {
    setBusy(true)
    try { for (const n of DEFAULT_CATS) if (!list.some(c => c.name.toLowerCase() === n.toLowerCase())) await add(n) }
    catch (e) { console.error(e); alert('Could not save. Please check your Firestore rules for "categories".') }
    setBusy(false)
  }
  return (
    <>
      <div className="box" style={{ margin: 0 }}>
        <h3>Add Category</h3>
        <label>Category name (e.g. Shoes, Perfume, Belts)</label>
        <input value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && addOne()} />
        <button className="btn full" style={{ marginTop: 16 }} disabled={busy} onClick={addOne}>+ Add Category</button>
        {list.length === 0 && <button className="btn o full" style={{ marginTop: 10 }} disabled={busy} onClick={addDefaults}>Add common categories</button>}
      </div>
      <div style={{ marginTop: 18 }}>
        {list.length === 0 && <div className="empty">No categories yet.</div>}
        {list.map(c => (
          <div className="ord" key={c.id}><div className="i">
            <b>{c.name}</b>
            <div className="acts">
              <button className="btn r s" onClick={() => confirm(`Delete category "${c.name}"? Products in it will not be deleted.`) && deleteDoc(doc(db, 'categories', c.id))}>Delete</button>
            </div></div></div>))}
      </div>
    </>
  )
}

function ProductForm({ p, onClose }) {
  const [f, setF] = useState(p || { name: '', price: '', desc: '', image: '', category: '', gender: 'Unisex' })
  const cats = useList('categories')
  const set = k => e => setF({ ...f, [k]: e.target.value })
  const [sz, setSz] = useState((p?.sizes || []).join(', '))
  const [imgs, setImgs] = useState(p ? imgsOf(p) : [])
  useEffect(() => { // new-style product: full photos live in productImages/{id}
    if (p?.id && !(p.images && p.images.length)) getDoc(doc(db, 'productImages', p.id)).then(s => { const l = s.data()?.images; if (l?.length) setImgs(l) }).catch(console.error)
  }, [])
  const readImg = file => new Promise(res => { // compress one photo -> base64
    const r = new FileReader()
    r.onerror = () => res(null)
    r.onload = ev => {
      const im = new Image()
      im.onerror = () => res(null)
      im.onload = () => {
        const k = Math.min(1, 650 / Math.max(im.width, im.height)), c = document.createElement('canvas')
        c.width = im.width * k; c.height = im.height * k
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height)
        res(c.toDataURL('image/jpeg', 0.72))
      }
      im.src = ev.target.result
    }
    r.readAsDataURL(file)
  })
  async function pick(e) { // up to MAX_PHOTOS photos, order of selection is kept
    const files = [...e.target.files], room = MAX_PHOTOS - imgs.length
    e.target.value = ''
    if (files.length > room) alert(`Maximum ${MAX_PHOTOS} photos per product. Only the first ${room} were added.`)
    const out = (await Promise.all(files.slice(0, room).map(readImg))).filter(Boolean)
    setImgs(x => [...x, ...out].slice(0, MAX_PHOTOS))
  }
  const move = (i, d) => setImgs(x => { const j = i + d; if (j < 0 || j >= x.length) return x; const c = [...x];[c[i], c[j]] = [c[j], c[i]]; return c })
  const dragI = useRef(null)
  const dropOn = j => { const i = dragI.current; dragI.current = null; if (i == null || i === j) return; setImgs(x => { const c = [...x], [m] = c.splice(i, 1); c.splice(j, 0, m); return c }) }
  const [busy, setBusy] = useState(false), lock = useRef(false), newId = useRef(doc(collection(db, 'products')).id)
  async function save() {
    if (lock.current) return
    if (!f.name.trim() || !Number(f.price) || !imgs.length) return alert('Name, price and at least one photo are required')
    lock.current = true; setBusy(true)   // double-click guard
    try {
      let list = imgs
      const size = a => a.reduce((t, x) => t + x.length, 0)
      for (const [d, q] of [[560, 0.68], [480, 0.62], [400, 0.56], [340, 0.5]]) { // keep the photos doc under Firestore's 1MB limit
        if (size(list) <= 900000) break
        list = await Promise.all(imgs.map(x => makeThumb(x, d, q)))
      }
      if (size(list) > 900000) throw new Error('photos too large')
      const id = p?.id || newId.current, thumb = await makeThumb(list[0], 320)
      // list doc stays tiny (thumb only); full photos go to a separate doc that is read only when needed
      const data = { name: f.name.trim(), price: Number(f.price), desc: f.desc || '', category: f.category || '', gender: f.gender || 'Unisex', thumb, imageCount: list.length, sizes: sz.split(',').map(x => x.trim()).filter(Boolean), image: deleteField(), images: deleteField() }
      await setDoc(doc(db, 'productImages', id), { images: list })
      if (p?.id) await updateDoc(doc(db, 'products', id), data)
      else { const { image, images, ...rest } = data; await setDoc(doc(db, 'products', id), { ...rest, createdAt: serverTimestamp() }) }
      onClose()
    } catch (e) { console.error(e); lock.current = false; setBusy(false); alert('Could not save the product. Please try again.') }
  }
  return (
    <div className="modal"><div className="box">
      <h3>{p?.id ? 'Edit' : 'Add'} Product</h3>
      <label>Product Name *</label><input value={f.name} onChange={set('name')} />
      <label>Price (Rs.) *</label><input type="number" value={f.price} onChange={set('price')} />
      <label>Category</label>
      <select value={f.category || ''} onChange={set('category')}>
        <option value="">— No category —</option>
        {cats.map(c => <option key={c.id} value={c.name}>{c.name}</option>)}
        {f.category && !cats.some(c => c.name === f.category) && <option value={f.category}>{f.category}</option>}
      </select>
      {cats.length === 0 && <small style={{ color: '#7a5a60' }}>Add categories first in the 🗂 Categories tab.</small>}
      <label>For (Men / Women)</label>
      <select value={f.gender || 'Unisex'} onChange={set('gender')}>
        <option value="Women">Women</option><option value="Men">Men</option><option value="Unisex">Unisex (shows in both)</option>
      </select>
      <label>Description</label><textarea rows="2" value={f.desc} onChange={set('desc')} />
      <label>Sizes (separate with commas)</label><input value={sz} onChange={e => setSz(e.target.value)} placeholder="S, M, L, XL" />
      <div className="chips">{['S, M, L, XL', 'S, M, L, XL, XXL', '28, 30, 32, 34', 'Free Size'].map(x => <button key={x} type="button" className="chip" onClick={() => setSz(x)}>{x}</button>)}</div>
      <label>Photos * ({imgs.length}/{MAX_PHOTOS}) — first photo is the cover. Use ◀ ▶ (or drag) to change the order</label>
      <input type="file" accept="image/*" multiple onChange={pick} disabled={imgs.length >= MAX_PHOTOS} />
      <div className="chips" style={{ marginTop: 10, gap: 12 }}>{imgs.map((x, i) => (
        <div key={x.length + '-' + i} draggable onDragStart={() => { dragI.current = i }} onDragOver={e => e.preventDefault()} onDrop={() => dropOn(i)}
          style={{ position: 'relative', width: 84, cursor: 'grab' }}>
          <img src={x} draggable={false} style={{ width: 84, height: 110, objectFit: 'cover', borderRadius: 8, display: 'block', outline: i === 0 ? '2px solid var(--pink)' : 'none' }} />
          <span style={{ position: 'absolute', left: 4, top: 4, background: i === 0 ? 'var(--pink)' : 'rgba(0,0,0,.65)', color: i === 0 ? '#2b0f17' : '#fff', fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 10 }}>{i === 0 ? 'COVER' : i + 1}</span>
          <button type="button" className="x2" style={{ position: 'absolute', top: -6, right: -6, background: '#c0213a', color: '#fff', borderRadius: '50%', width: 22, height: 22, fontSize: 11 }} onClick={() => setImgs(imgs.filter((_, j) => j !== i))}>✕</button>
          <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
            <button type="button" className="chip" disabled={i === 0} style={{ flex: 1, padding: '4px 0', fontSize: 13, opacity: i === 0 ? .35 : 1 }} onClick={() => move(i, -1)}>◀</button>
            <button type="button" className="chip" disabled={i === imgs.length - 1} style={{ flex: 1, padding: '4px 0', fontSize: 13, opacity: i === imgs.length - 1 ? .35 : 1 }} onClick={() => move(i, 1)}>▶</button>
          </div>
        </div>))}</div>
      <div className="row" style={{ marginTop: 18 }}><button className="btn o" onClick={onClose}>Cancel</button><button className="btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button></div>
    </div></div>
  )
}

function Optimize({ all }) {
  const old = all.filter(p => p.images && p.images.length), [busy, setBusy] = useState(''), 
  run = async () => {
    try {
      for (let i = 0; i < old.length; i++) {
        const p = old[i]; setBusy(`Optimizing ${i + 1}/${old.length}…`)
        const imgs = imgsOf(p), thumb = await makeThumb(imgs[0], 320)
        await setDoc(doc(db, 'productImages', p.id), { images: imgs })
        await updateDoc(doc(db, 'products', p.id), { thumb, imageCount: list.length, image: deleteField(), images: deleteField() })
      }
      setBusy('')
    } catch (e) { console.error(e); setBusy(''); alert('Failed. Please check your Firestore rules for "productImages".') }
  }
  if (!old.length) return null
  return <div className="box" style={{ margin: '0 0 14px' }}><b>{old.length} old product(s) are slow</b><br /><small>Moves their big photos out of the list so the page loads fast. Run once.</small>
    <button className="btn full" style={{ marginTop: 10 }} disabled={!!busy} onClick={run}>{busy || 'Speed up now'}</button></div>
}

function Products() {
  const all = useList('products'), cats = useList('categories'), [edit, setEdit] = useState(null), [fc, setFc] = useState('All')
  const list = fc === 'All' ? all : all.filter(p => p.category === fc)
  return (
    <>
      <Optimize all={all} />
      <button className="btn" onClick={() => setEdit({})}>+ Add New Product</button>
      {cats.length > 0 && <div className="fbar" style={{ marginTop: 14 }}>
        <button className={'fchip' + (fc === 'All' ? ' on' : '')} style={{ '--i': 0 }} onClick={() => setFc('All')}><span>All</span></button>
        {cats.map((c, i) => <button key={c.id} className={'fchip' + (fc === c.name ? ' on' : '')} style={{ '--i': i + 1 }} onClick={() => setFc(c.name)}><span>{c.name}</span></button>)}
      </div>}
      <div className="grid" style={{ marginTop: 18 }}>{list.map(p => (
        <div className={'card' + (p.soldOut || (p.sizes?.length > 0 && p.sizes.every(s => (p.soldSizes || []).includes(s))) ? ' sold' : '')} key={p.id}><div className="imgw" style={{ cursor: 'default' }}><img src={thumbOf(p)} alt="" loading="lazy" />{(p.soldOut || (p.sizes?.length > 0 && p.sizes.every(s => (p.soldSizes || []).includes(s)))) && <span className="soldtag">OUT OF STOCK</span>}</div>
          <div className="b"><h3>{p.name}</h3><div className="p">{money(p.price)}</div>
            <div className="sz">{[p.category || 'No category', p.gender || 'Unisex'].join(' • ')}</div>
            {p.sizes?.length ? <div className="sz">Sizes <small>(tap a size to mark it sold out)</small>
              <div className="chips" style={{ marginTop: 6 }}>{p.sizes.map(s => { const out = (p.soldSizes || []).includes(s); return (
                <button key={s} className={'chip' + (out ? ' soldsize' : '')} onClick={() => updateDoc(doc(db, 'products', p.id), { soldSizes: out ? arrayRemove(s) : arrayUnion(s) })}>{s}{out && ' ✕'}</button>) })}</div></div> : <div className="sz">No sizes</div>}
            <div className="acts"><button className="btn s" onClick={() => setEdit(p)}>Edit</button>
              <button className={'btn s ' + (p.soldOut ? 'g' : 'o')} onClick={() => updateDoc(doc(db, 'products', p.id), { soldOut: !p.soldOut })}>{p.soldOut ? '✅ Back in stock' : '🚫 Out of stock'}</button>
              <button className="btn r s" onClick={() => confirm('Delete this product?') && Promise.all([deleteDoc(doc(db, 'products', p.id)), deleteDoc(doc(db, 'productImages', p.id))])}>Delete</button></div></div></div>))}</div>
      {edit && <ProductForm p={edit.id ? edit : null} onClose={() => setEdit(null)} />}
    </>
  )
}

function App() {
  const [user, setUser] = useState(undefined), [tab, setTab] = useState('O')
  useEffect(() => onAuthStateChanged(auth, setUser), [])
  if (user === undefined) return <div className="empty">Loading…</div>
  return (
    <>
      <header><a href="/" className="logo"><img src="/logo.jpeg" alt="" onError={e => e.target.style.display = 'none'} />E<span>L</span>ORA <small style={{ fontSize: 12, color: 'var(--mute)' }}>ADMIN</small></a>
        {user && <button className="btn o s" onClick={() => signOut(auth)}>Logout</button>}</header>
      <div className="wrap">
        {!user ? <Login /> : <>
          <div className="tabs">
            <button className={tab === 'O' ? 'on' : ''} onClick={() => setTab('O')}>📦 Orders</button>
            <button className={tab === 'P' ? 'on' : ''} onClick={() => setTab('P')}>👗 Products</button>
            <button className={tab === 'C' ? 'on' : ''} onClick={() => setTab('C')}>🗂 Categories</button>
            <button className={tab === 'F' ? 'on' : ''} onClick={() => setTab('F')}>🎁 Offers</button>
            <button className={tab === 'S' ? 'on' : ''} onClick={() => setTab('S')}>⚙️ Settings</button>
          </div>
          {tab === 'O' ? <Orders /> : tab === 'P' ? <Products /> : tab === 'C' ? <Categories /> : tab === 'F' ? <Offers /> : <Settings />}
        </>}
      </div>
    </>
  )
}
createRoot(document.getElementById('root')).render(<App />)
