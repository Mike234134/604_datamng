import { useState, useEffect } from 'react'
import { DOCTORS, SERVICES, loadDemoSlots } from './data'

export default function Patient({onBook}){
 const empty={name:'',email:'',phone:'',date_of_birth:'',insurance_id:'',doctor:'lee',date:'',slot_id:'',reason:''};
 const [f,setF]=useState(empty);const [done,setDone]=useState(null);const [err,setErr]=useState('');
 const [slots,setSlots]=useState([]);const [slotsError,setSlotsError]=useState('');const [loadingSlots,setLoadingSlots]=useState(false);const [saving,setSaving]=useState(false);
 const set=k=>e=>setF({...f,[k]:e.target.value});
 const today=new Date().toISOString().slice(0,10);
 useEffect(()=>{
  setSlots([]);setSlotsError('');
  if(!f.date){setLoadingSlots(false);return}
  const controller=new AbortController();
  setLoadingSlots(true);
  loadDemoSlots(f.doctor,f.date,controller.signal)
   .then(setSlots)
   .catch(error=>{if(error.name!=='AbortError')setSlotsError(error.message)})
   .finally(()=>{if(!controller.signal.aborted)setLoadingSlots(false)});
  return()=>controller.abort()
 },[f.doctor,f.date]);
 const submit=async e=>{
  e.preventDefault();if(saving)return;setErr('');setSaving(true);
  try{await onBook({...f,status:'pending'});setDone(f);setF(empty)}
  catch(error){setErr(error.message)}
  finally{setSaving(false)}
 };
 return <main className="wrap">
  <div className="hero">
   <div><h1>Care that starts with listening.</h1><p>Try booking a  visit with a Mary's Clinic doctors online .</p><a className="btn" href="#book">Book an appointment</a></div>
   <div className="hours"><h3>Opening hours</h3><dl><dt>Mon–Fri</dt><dd>8:00 am – 6:00 pm</dd><dt>Saturday</dt><dd>9:00 am – 1:00 pm</dd><dt>Sunday</dt><dd>Closed</dd></dl></div>
  </div>
  <section id="services"><h2>Services</h2><div className="grid">{SERVICES.map(s=><div className="card" key={s[0]}><h3>{s[0]}</h3><p>{s[1]}</p></div>)}</div></section>
  <section id="doctors"><h2>Our doctors</h2><div className="grid">{DOCTORS.map(d=><div className="card doc" key={d.id}><div className="avatar">{d.name.split(' ')[2][0]}</div><div><h3 style={{margin:0}}>{d.name}</h3><p>{d.role}</p></div></div>)}</div></section>
  <section id="book"><h2>Book an appointment</h2>
   {done?<div className="msg" role="status"><p style={{margin:0}}>Thanks, {done.name}. </p><p style={{margin:'10px 0 0'}}><button className="ghost sm" onClick={()=>setDone(null)}>Book another visit</button></p></div>:
   <form onSubmit={submit}>
    <label>Full name<input required value={f.name} onChange={set('name')} autoComplete="name"/></label>
    <label>Email<input required type="email" value={f.email} onChange={set('email')} autoComplete="email"/></label>
    <label>Phone<input required type="tel" value={f.phone} onChange={set('phone')} autoComplete="tel"/></label>
    <label>Date of birth<input required type="date" max={today} value={f.date_of_birth} onChange={set('date_of_birth')} autoComplete="bday"/></label>
    <label>Insurance ID<input required value={f.insurance_id} onChange={set('insurance_id')}/></label>
    <label>Doctor<select value={f.doctor} onChange={e=>setF({...f,doctor:e.target.value,slot_id:''})}>{DOCTORS.map(d=><option key={d.id} value={d.id}>{d.name} – {d.role}</option>)}</select></label>
    <label>Preferred date<input required type="date" min={today} value={f.date} onChange={e=>setF({...f,date:e.target.value,slot_id:''})}/></label>
    <label> Time slot<select required value={f.slot_id} onChange={set('slot_id')} disabled={!f.date||loadingSlots||!!slotsError}>
     <option value="">{loadingSlots?'Loading available times…':'Select a time'}</option>
     {slots.map(s=><option key={s.id} value={s.id}>{s.start} – {s.end}</option>)}
    </select></label>
    {f.date&&!loadingSlots&&!slotsError&&slots.length===0&&<div className="msg">No times available for this doctor on this date. Choose another date.</div>}
    {slotsError&&<div className="err" role="alert">Could not load  times: {slotsError}</div>}
    <label>Reason for visit<textarea required rows="3" value={f.reason} onChange={set('reason')}/></label>
    {err&&<div className="err" role="alert">{err}</div>}
    <div><button type="submit" disabled={saving||loadingSlots||!f.slot_id}>Request appointment</button></div>
   </form>}
  </section>
 </main>;
}
