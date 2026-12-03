export const DOCTORS=[
 {id:'lee',name:'Dr. Mina Lee',role:'Family medicine',email:'dr.lee@harborstreet.test'},
 {id:'osei',name:'Dr. Kofi Osei',role:'Pediatrics',email:'dr.osei@harborstreet.test'},
 {id:'ruiz',name:'Dr. Ana Ruiz',role:'Women’s health',email:'dr.ruiz@harborstreet.test'}];
export const DEMO_PASSWORD='demo1234';
export const SERVICES=[['Annual check-ups','Full physical, bloodwork review and a plan for the year ahead.'],['Sick visits','Same-day appointments for infections, injuries and flare-ups.'],['Vaccinations','Flu, travel and childhood immunizations.'],['Chronic care','Ongoing support for diabetes, asthma and blood pressure.']];
const request=async(path,options={})=>{
 const response=await fetch(`/api${path}`,{
  ...options,
  headers:{'Content-Type':'application/json',...options.headers}
 });
 if(response.status===204)return null;
 const body=await response.json();
 if(!response.ok)throw new Error(body.error||'The request could not be completed.');
 return body;
};
export const loadRequests=()=>request('/appointment-requests');
export const createRequest=a=>request('/appointment-requests',{method:'POST',body:JSON.stringify(a)});
export const updateRequest=(id,a)=>request(`/appointment-requests/${id}`,{method:'PUT',body:JSON.stringify(a)});
export const deleteRequest=id=>request(`/appointment-requests/${id}`,{method:'DELETE'});
export const loadDemoSlots=(doctor,date,signal)=>request(`/demo-slots?${new URLSearchParams({doctor,date})}`,{signal});
export const route=()=>location.hash==='#admin'?'admin':'home';
