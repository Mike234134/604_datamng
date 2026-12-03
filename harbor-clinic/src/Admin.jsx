import { useState, useEffect } from 'react'
import { DOCTORS, loadDemoSlots } from './data'

function Reschedule({appointment,onSave,onClose,busy}){
 const [date,setDate]=useState(appointment.date);
 const [slot,setSlot]=useState('');
 const [slots,setSlots]=useState([]);
 const [loading,setLoading]=useState(false);
 const [err,setErr]=useState('');
 const today=new Date().toISOString().slice(0,10);
 useEffect(()=>{
  const controller=new AbortController();
  setSlots([]);setSlot('');setErr('');
  if(!date){setLoading(false);return}
  setLoading(true);
  loadDemoSlots(appointment.doctor,date,controller.signal)
   .then(setSlots)
   .catch(error=>{if(error.name!=='AbortError')setErr(error.message)})
   .finally(()=>{if(!controller.signal.aborted)setLoading(false)});
  return()=>controller.abort()
 },[appointment.doctor,date]);
 return <form onSubmit={e=>{e.preventDefault();onSave(slot)}} style={{marginTop:10}}>
  <label>New date<input type="date" min={today} required value={date} onChange={e=>setDate(e.target.value)}/></label>
  <label>Available time<select required value={slot} onChange={e=>setSlot(e.target.value)} disabled={loading||!!err}>
   <option value="">{loading?'Loading available times…':'Select a time'}</option>
   {slots.map(s=><option key={s.id} value={s.id}>{s.start} – {s.end}</option>)}
  </select></label>
  {date&&!loading&&!err&&slots.length===0&&<div className="msg">No available times for this date.</div>}
  {err&&<div className="err" role="alert">Could not load times: {err}</div>}
  <div><button className="sm" type="submit" disabled={busy||!slot}>Save time</button> <button className="ghost sm" type="button" disabled={busy} onClick={onClose}>Close</button></div>
 </form>;
}

export default function Admin({doc,appts,update,remove}){
 const [filter,setFilter]=useState('mine');
 const [status,setStatus]=useState('all');
 const [err,setErr]=useState('');
 const [editing,setEditing]=useState(null);
 const [busy,setBusy]=useState(null);
 const rows=appts.filter(a=>(filter==='all'||a.doctor===doc.id)&&(status==='all'||a.status===status)).sort((a,b)=>a.date.localeCompare(b.date));
 const mine=appts.filter(a=>a.doctor===doc.id);
 const count=s=>mine.filter(a=>a.status===s).length;
 const setS=async(id,s)=>{
  setErr('');setBusy(id);
  try{await update(id,{status:s})}
  catch(error){setErr(error.message)}
  finally{setBusy(null)}
 };
 const saveTime=async(id,slot_id)=>{
  setErr('');setBusy(id);
  try{await update(id,{slot_id});setEditing(null)}
  catch(error){setErr(error.message)}
  finally{setBusy(null)}
 };
 const del=async id=>{
  if(!window.confirm('Delete this appointment request and release its time slot?'))return;
  setErr('');setBusy(id);
  try{await remove(id);setEditing(null)}
  catch(error){setErr(error.message)}
  finally{setBusy(null)}
 };
 const name=id=>DOCTORS.find(d=>d.id===id)?.name||id;
 return <main className="wrap" style={{padding:'32px 20px'}}>
  <h2>Welcome, {doc.name}</h2>
  <div className="stats">
   <div className="card"><b>{count('pending')}</b>Waiting for reply</div>
   <div className="card"><b>{count('confirmed')}</b>Confirmed</div>
   <div className="card"><b>{count('cancelled')}</b>Cancelled</div>
  </div>
  <div style={{display:'flex',gap:12,flexWrap:'wrap',marginBottom:14}}>
   <select aria-label="Whose appointments" style={{width:'auto'}} value={filter} onChange={e=>setFilter(e.target.value)}><option value="mine">My patients</option><option value="all">All doctors</option></select>
   <select aria-label="Status" style={{width:'auto'}} value={status} onChange={e=>setStatus(e.target.value)}><option value="all">Any status</option><option value="pending">Pending</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option></select>
  </div>
  {err&&<div className="err" role="alert">{err}</div>}
  {rows.length===0?<div className="msg">No appointments match. New requests from the patient site appear here.</div>:
  <div className="tw"><table><thead><tr><th>Date</th><th>Patient</th><th>Doctor</th><th>Reason</th><th>Status</th><th>Actions</th></tr></thead><tbody>
   {rows.map(a=><tr key={a.id}><td>{a.date}{a.start&&<><br/>{a.start} – {a.end}</>}</td><td>{a.name}<br/><span style={{color:'var(--muted)'}}>{a.email}</span></td><td>{name(a.doctor)}</td><td>{a.reason}</td>
    <td><span className={'tag '+a.status}>{a.status}</span></td>
    <td><div style={{whiteSpace:'nowrap'}}><button className="sm" disabled={busy!==null||!a.patient_id||!a.slot_id} onClick={()=>setS(a.id,'confirmed')}>Confirm</button> <button className="ghost sm" disabled={busy!==null} onClick={()=>setS(a.id,'cancelled')}>Cancel</button> <button className="ghost sm" disabled={busy!==null||!a.patient_id||a.status==='cancelled'} onClick={()=>setEditing(editing===a.id?null:a.id)}>Reschedule</button> <button className="ghost sm" disabled={busy!==null} onClick={()=>del(a.id)}>Delete</button></div>
     {!a.patient_id&&<span>Patient details required before scheduling.</span>}
     {a.patient_id&&!a.slot_id&&<span>Select a time slot to confirm.</span>}
     {editing===a.id&&<Reschedule key={a.id} appointment={a} busy={busy!==null} onSave={slot=>saveTime(a.id,slot)} onClose={()=>setEditing(null)}/>}
    </td></tr>)}
  </tbody></table></div>}
 </main>;
}
