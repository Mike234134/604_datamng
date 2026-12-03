import { useState, useEffect } from 'react'
import { createRequest, loadRequests, route, updateRequest, deleteRequest } from './data'
import Patient from './Patient'
import Login from './Login'
import Admin from './Admin'

export default function App(){
 const [page,setPage]=useState(route());
 const [appts,setAppts]=useState([]);
 const [doc,setDoc]=useState(null);
 const [loading,setLoading]=useState(true);
 const [loadError,setLoadError]=useState('');
 const refresh=async()=>{
  setLoading(true);setLoadError('');
  try{setAppts(await loadRequests())}
  catch(e){setLoadError(e.message)}
  finally{setLoading(false)}
 };
 useEffect(()=>{
  const f=()=>{setPage(route());window.scrollTo(0,0)};
  window.addEventListener('hashchange',f);
  refresh();
  return()=>window.removeEventListener('hashchange',f)
 },[]);
 const create=async a=>{
  const saved=await createRequest(a);
  setAppts(rows=>[...rows,saved]);
 };
 const update=async(id,changes)=>{
  const saved=await updateRequest(id,changes);
  setAppts(rows=>rows.map(a=>a.id===id?saved:a));
 };
 const remove=async id=>{
  await deleteRequest(id);
  setAppts(rows=>rows.filter(a=>a.id!==id));
 };
 return <>
  <header className="top"><div className="wrap">
   <a className="brand" href="#">Mary's Clinic</a>
   <nav>{page==='home'?<><a className="hide" ></a><a className="hide" ></a><a ></a><a href="#admin">Doctor sign in</a></>
    :<><a href="#">Patient site</a>{doc&&<button className="ghost sm" onClick={()=>setDoc(null)}>Sign out</button>}</>}</nav>
  </div></header>
  {loading?<main className="wrap"><div className="msg">Loading appointment requests…</div></main>:
   loadError?<main className="wrap"><div className="err" role="alert">Could not load appointment requests: {loadError} <button className="ghost sm" onClick={refresh}>Retry</button></div></main>:
   page==='home'?<Patient onBook={create}/>:doc?<Admin doc={doc} appts={appts} update={update} remove={remove}/>:<Login onLogin={setDoc}/>}
  <footer><div className="wrap">Mary's Clinic ·  Do not enter real medical information.</div></footer>
 </>;
}
