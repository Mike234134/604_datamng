import { useState } from 'react'
import { DOCTORS, DEMO_PASSWORD } from './data'

export default function Login({onLogin}){
 const [email,setEmail]=useState('');const [pw,setPw]=useState('');const [err,setErr]=useState('');
 const submit=e=>{e.preventDefault();
  const d=DOCTORS.find(x=>x.email===email.trim().toLowerCase());
  if(d&&pw===DEMO_PASSWORD)onLogin(d);else setErr('Email or password is incorrect. Check both and try again.')};
 return <main className="wrap"><div className="login card">
  <h2>Doctor sign in</h2>
  <form onSubmit={submit}>
   <label>Work email<input type="email" required value={email} onChange={e=>setEmail(e.target.value)} autoComplete="username"/></label>
   <label>Password<input type="password" required value={pw} onChange={e=>setPw(e.target.value)} autoComplete="current-password"/></label>
   {err&&<div className="err" role="alert">{err}</div>}
   <div><button type="submit">Sign in</button></div>
  </form>
  <p style={{marginTop:18,fontSize:'.88rem',color:'var(--muted)'}}>Demo login: dr.lee@harborstreet.test, password demo1234</p>
 </div></main>;
}
