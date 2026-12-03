// Mary's Clinic - REST API (Express + SQLite) on top of clinic.db
import express from 'express'
import Database from 'better-sqlite3'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { DEMO_DOCTORS } from './demo-doctors.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const db = new Database(process.env.DB_PATH || path.join(here, 'clinic.db'))
db.pragma('foreign_keys = ON')
db.pragma('journal_mode = WAL')
db.exec(`
  CREATE TABLE IF NOT EXISTS Appointment_Request (
    Request_ID INTEGER PRIMARY KEY AUTOINCREMENT,
    Name TEXT NOT NULL,
    Email TEXT NOT NULL,
    Doctor TEXT NOT NULL,
    Date TEXT NOT NULL,
    Reason TEXT NOT NULL,
    Status TEXT NOT NULL DEFAULT 'pending'
      CHECK (Status IN ('pending', 'confirmed', 'cancelled'))
  )
`)
if (!db.prepare("SELECT 1 FROM pragma_table_info('Appointment_Request') WHERE name = 'Patient_ID'").get())
  db.exec('ALTER TABLE Appointment_Request ADD COLUMN Patient_ID CHAR(5) REFERENCES Patient(Patient_ID)')
if (!db.prepare("SELECT 1 FROM pragma_table_info('Appointment_Request') WHERE name = 'Slot_ID'").get())
  db.exec('ALTER TABLE Appointment_Request ADD COLUMN Slot_ID CHAR(5) REFERENCES Time_Slot(Slot_ID)')
if (!db.prepare("SELECT 1 FROM pragma_table_info('Appointment_Request') WHERE name = 'Appointment_ID'").get())
  db.exec('ALTER TABLE Appointment_Request ADD COLUMN Appointment_ID CHAR(5) REFERENCES Appointment(Appointment_ID) ON DELETE SET NULL')

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const bad = m => new HttpError(400, m)
const notFound = m => new HttpError(404, m)
const conflict = m => new HttpError(409, m)

// ---------- helpers
const PREFIX = { Employee: 'E', Patient: 'P', Time_Slot: 'S', Appointment: 'A' }
const PK = { Employee: 'Employee_ID', Patient: 'Patient_ID', Time_Slot: 'Slot_ID', Appointment: 'Appointment_ID' }
function nextId(table) {                      // E0001, P0001 ... (CHAR(5))
  const last = db.prepare(`SELECT MAX(${PK[table]}) AS m FROM ${table}`).get().m
  const n = last ? parseInt(last.slice(1), 10) + 1 : 1
  if (n > 9999) throw conflict(`${table} is full (IDs run out at ${PREFIX[table]}9999)`)
  return PREFIX[table] + String(n).padStart(4, '0')
}
const str = (v, label) => {
  const s = typeof v === 'string' ? v.trim() : ''
  if (!s) throw bad(`${label} is required`)
  return s
}
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))
const isTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s)
const today = () => new Date().toISOString().slice(0, 10)
const tx = fn => db.transaction(fn).immediate()

// SQLite constraint errors -> friendly messages
function friendly(e) {
  if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    const m = String(e.message)
    if (m.includes('Phone')) return conflict('that phone number is already in use')
    if (m.includes('Appointment.Slot_ID')) return conflict('that slot is already booked')
    if (m.includes('Room')) return conflict('that room is already used at that time')
    if (m.includes('Employee_ID')) return conflict('that staff member already has a slot at that time')
    return conflict('duplicate value')
  }
  if (e.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return conflict('record is linked to other records')
  if (e.code === 'SQLITE_CONSTRAINT_CHECK') return bad('end time must be after start time')
  return e
}

// ---------- queries
const APPT_SQL = `
  SELECT a.Appointment_ID AS id, a.Slot_ID AS slot_id, a.Patient_ID AS patient_id, a.Employee_ID AS employee_id,
         t.Date AS date, t.Start_Time AS start, t.End_Time AS end, t.Room AS room,
         p.Name AS patient_name, p.Email AS patient_email, p.Phone AS patient_phone,
         e.Name AS staff_name, e.Role AS staff_role
  FROM Appointment a
  JOIN Time_Slot t ON t.Slot_ID = a.Slot_ID
  JOIN Patient  p ON p.Patient_ID = a.Patient_ID
  JOIN Employee e ON e.Employee_ID = a.Employee_ID`
const apptById = id => db.prepare(APPT_SQL + ' WHERE a.Appointment_ID = ?').get(id)

const SLOT_SQL = `
  SELECT t.Slot_ID AS id, t.Date AS date, t.Start_Time AS start, t.End_Time AS end, t.Room AS room,
         t.Employee_ID AS employee_id, e.Name AS staff_name, e.Role AS staff_role,
         a.Appointment_ID AS appointment_id
  FROM Time_Slot t
  JOIN Employee e ON e.Employee_ID = t.Employee_ID
  LEFT JOIN Appointment a ON a.Slot_ID = t.Slot_ID`
const slotById = id => db.prepare(SLOT_SQL + ' WHERE t.Slot_ID = ?').get(id)

const REQUEST_SQL = `SELECT r.Request_ID AS id, r.Name AS name, r.Email AS email,
  r.Doctor AS doctor, r.Date AS date, r.Reason AS reason, r.Status AS status, r.Patient_ID AS patient_id,
  r.Slot_ID AS slot_id, r.Appointment_ID AS appointment_id, t.Start_Time AS start, t.End_Time AS end
  FROM Appointment_Request r LEFT JOIN Time_Slot t ON t.Slot_ID = r.Slot_ID`
const requestById = id => db.prepare(REQUEST_SQL + ' WHERE r.Request_ID = ?').get(id)
function requestBody(b) {
  const email = str(b.email, 'email')
  if (!email.includes('@')) throw bad('email looks invalid')
  const date = str(b.date, 'date')
  if (!isDate(date)) throw bad('date must look like YYYY-MM-DD')
  if (date < today()) throw bad('preferred date must be today or later')
  const status = b.status === undefined ? 'pending' : str(b.status, 'status')
  if (!['pending', 'confirmed', 'cancelled'].includes(status)) throw bad('invalid status')
  return [str(b.name, 'name'), email, str(b.doctor, 'doctor'), date, str(b.reason, 'reason'), status]
}

// clash check: a patient can't be in two places at once
function assertNoPatientClash(patientId, slot, ignoreApptId = null) {
  const clash = db.prepare(`
    SELECT 1 FROM Appointment a JOIN Time_Slot t ON t.Slot_ID = a.Slot_ID
    WHERE a.Patient_ID = ? AND t.Date = ? AND t.Start_Time < ? AND t.End_Time > ?
      AND a.Appointment_ID IS NOT ?`).get(patientId, slot.Date, slot.End_Time, slot.Start_Time, ignoreApptId)
  if (clash) throw conflict('this patient already has an overlapping appointment')
}

function bookSlot(patientId, slotId) {
  const slot = db.prepare('SELECT * FROM Time_Slot WHERE Slot_ID = ?').get(slotId)
  if (!slot) throw bad('unknown time slot')
  if (slot.Date < today()) throw bad('that slot is in the past')
  if (db.prepare('SELECT 1 FROM Appointment WHERE Slot_ID = ?').get(slotId)) throw conflict('that slot is already booked')
  assertNoPatientClash(patientId, slot)
  const id = nextId('Appointment')
  db.prepare('INSERT INTO Appointment (Appointment_ID, Slot_ID, Patient_ID, Employee_ID) VALUES (?,?,?,?)')
    .run(id, slotId, patientId, slot.Employee_ID)
  return id
}

// ---------- app
const app = express()
app.use(express.json())
const h = fn => (req, res, next) => { try { fn(req, res) } catch (e) { next(friendly(e)) } }

app.get('/api/demo-slots', h((req, res) => {
  if (!Object.hasOwn(DEMO_DOCTORS, req.query.doctor)) throw bad('unknown doctor')
  const doctor = DEMO_DOCTORS[req.query.doctor]
  const date = str(req.query.date, 'date')
  if (!isDate(date)) throw bad('date must look like YYYY-MM-DD')
  const sql = SLOT_SQL + ` WHERE e.Email = ? AND t.Room = ? AND t.Date = ? AND t.Date >= ?
    AND a.Appointment_ID IS NULL ORDER BY t.Start_Time`
  res.json(db.prepare(sql).all(doctor.email, doctor.room, date, today()))
}))

// ===== Appointment requests used by the existing patient/admin screens
app.get('/api/appointment-requests', h((req, res) => {
  res.json(db.prepare(REQUEST_SQL + ' ORDER BY r.Date, r.Request_ID').all())
}))
app.get('/api/appointment-requests/:id', h((req, res) => {
  const row = requestById(req.params.id)
  if (!row) throw notFound('appointment request not found')
  res.json(row)
}))
app.post('/api/appointment-requests', h((req, res) => {
  const values = requestBody(req.body)
  const patient = patientBody(req.body)
  const slotId = str(req.body.slot_id, 'time slot')
  const doctor = Object.hasOwn(DEMO_DOCTORS, req.body.doctor) && DEMO_DOCTORS[req.body.doctor]
  if (!doctor) throw bad('unknown doctor')
  if (values[5] !== 'pending') throw bad('new requests must be pending')
  const requestId = tx(() => {
    const slot = db.prepare(`SELECT t.Date, t.Room, e.Email FROM Time_Slot t
      JOIN Employee e ON e.Employee_ID = t.Employee_ID WHERE t.Slot_ID = ?`).get(slotId)
    if (!slot || slot.Email !== doctor.email || slot.Room !== doctor.room || slot.Date !== values[3])
      throw bad('time slot does not match the selected doctor and date')
    const row = db.prepare('SELECT * FROM Patient WHERE Phone = ?').get(patient[1])
    let patientId = row && row.Patient_ID
    if (row && (row.Name !== patient[0] || row.Email !== patient[2] ||
      row.Date_of_Birth !== patient[3] || row.Insurance_ID !== patient[4]))
      throw conflict('phone number is already registered with different patient details')
    if (!patientId) {
      patientId = nextId('Patient')
      db.prepare('INSERT INTO Patient (Patient_ID, Name, Phone, Email, Date_of_Birth, Insurance_ID) VALUES (?,?,?,?,?,?)')
        .run(patientId, ...patient)
    }
    const appointmentId = bookSlot(patientId, slotId)
    return db.prepare(`INSERT INTO Appointment_Request
      (Name, Email, Doctor, Date, Reason, Status, Patient_ID, Slot_ID, Appointment_ID)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(...values, patientId, slotId, appointmentId).lastInsertRowid
  })
  res.status(201).json(requestById(requestId))
}))
app.put('/api/appointment-requests/:id', h((req, res) => {
  tx(() => {
    const current = requestById(req.params.id)
    if (!current) throw notFound('appointment request not found')
    const changedDetails = ['name', 'email', 'doctor', 'date', 'reason'].some(key => Object.hasOwn(req.body, key))
    if (changedDetails && req.body.slot_id !== undefined) throw bad('reschedule separately from other request changes')
    const values = changedDetails ? requestBody({ ...current, ...req.body }) : null
    if (values && current.slot_id && (values[2] !== current.doctor || values[3] !== current.date))
      throw bad('doctor and date cannot be changed for a booked request')
    const status = (() => {
      let s = req.body.status !== undefined ? req.body.status : current.status
      s = typeof s === 'string' ? s.trim() : ''
      if (!s) s = 'pending'
      return s
    })()
    if (!['pending', 'confirmed', 'cancelled'].includes(status)) throw bad('invalid status')
    let slotId = current.slot_id
    let date = current.date
    let appointmentId = current.appointment_id
    if (req.body.slot_id !== undefined) {
      if (status === 'cancelled') throw conflict('confirm the request before rescheduling')
      if (!current.patient_id) throw conflict('this older request has no patient record and cannot be scheduled')
      const newSlotId = str(req.body.slot_id, 'time slot')
      const doctor = Object.hasOwn(DEMO_DOCTORS, current.doctor) && DEMO_DOCTORS[current.doctor]
      const slot = db.prepare(`SELECT t.*, e.Email FROM Time_Slot t
        JOIN Employee e ON e.Employee_ID = t.Employee_ID WHERE t.Slot_ID = ?`).get(newSlotId)
      if (!doctor || !slot || slot.Email !== doctor.email || slot.Room !== doctor.room)
        throw bad('time slot does not match the request doctor')
      if (slot.Date < today()) throw bad('that slot is in the past')
      if (appointmentId) {
        const existing = db.prepare('SELECT Appointment_ID FROM Appointment WHERE Slot_ID = ?').get(newSlotId)
        if (existing && existing.Appointment_ID !== appointmentId) throw conflict('that slot is already booked')
        assertNoPatientClash(current.patient_id, slot, appointmentId)
        db.prepare('UPDATE Appointment SET Slot_ID=?, Employee_ID=? WHERE Appointment_ID=?')
          .run(newSlotId, slot.Employee_ID, appointmentId)
      } else {
        appointmentId = bookSlot(current.patient_id, newSlotId)
      }
      slotId = newSlotId
      date = slot.Date
    }
    if (status === 'confirmed' && (!current.patient_id || !slotId))
      throw conflict('this older request needs a patient and time slot before it can be confirmed')
    if (status === 'cancelled' && appointmentId) {
      db.prepare('DELETE FROM Appointment WHERE Appointment_ID = ?').run(appointmentId)
      appointmentId = null
    } else if (status !== 'cancelled' && !appointmentId && slotId && current.patient_id) {
      appointmentId = bookSlot(current.patient_id, slotId)
    }
    if (values) {
      db.prepare(`UPDATE Appointment_Request SET Name=?, Email=?, Doctor=?, Date=?, Reason=?, Status=?, Appointment_ID=?
        WHERE Request_ID=?`).run(values[0], values[1], values[2], values[3], values[4], status, appointmentId, req.params.id)
    } else {
      db.prepare('UPDATE Appointment_Request SET Status=?, Appointment_ID=?, Slot_ID=?, Date=? WHERE Request_ID=?')
        .run(status, appointmentId, slotId, date, req.params.id)
    }
  })
  res.json(requestById(req.params.id))
}))
app.delete('/api/appointment-requests/:id', h((req, res) => {
  tx(() => {
    const current = requestById(req.params.id)
    if (!current) throw notFound('appointment request not found')
    db.prepare('DELETE FROM Appointment_Request WHERE Request_ID = ?').run(req.params.id)
    if (current.appointment_id) db.prepare('DELETE FROM Appointment WHERE Appointment_ID = ?').run(current.appointment_id)
    // If patient has no more appointment requests, delete the patient
    if (current.patient_id) {
      const hasRequests = db.prepare('SELECT COUNT(*) as count FROM Appointment_Request WHERE Patient_ID = ?').get(current.patient_id)
      if (hasRequests.count === 0) {
        db.prepare('DELETE FROM Patient WHERE Patient_ID = ?').run(current.patient_id)
      }
    }
  })
  res.status(204).end()
}))

// ===== Appointments
app.get('/api/appointments', h((req, res) => {
  const where = [], args = []
  if (req.query.employee_id) { where.push('a.Employee_ID = ?'); args.push(req.query.employee_id) }
  if (req.query.patient_id) { where.push('a.Patient_ID = ?'); args.push(req.query.patient_id) }
  if (req.query.date) { where.push('t.Date = ?'); args.push(req.query.date) }
  const sql = APPT_SQL + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY t.Date, t.Start_Time'
  res.json(db.prepare(sql).all(...args))
}))
app.get('/api/appointments/:id', h((req, res) => {
  const row = apptById(req.params.id); if (!row) throw notFound('appointment not found'); res.json(row)
}))
app.post('/api/appointments', h((req, res) => {
  const patientId = str(req.body.patient_id, 'patient'), slotId = str(req.body.slot_id, 'slot')
  const id = tx(() => {
    if (!db.prepare('SELECT 1 FROM Patient WHERE Patient_ID = ?').get(patientId)) throw bad('unknown patient')
    const slot = db.prepare('SELECT * FROM Time_Slot WHERE Slot_ID = ?').get(slotId)
    if (!slot) throw bad('unknown time slot')
    if (slot.Date < today()) throw bad('that slot is in the past')
    assertNoPatientClash(patientId, slot)
    const id = nextId('Appointment')
    db.prepare('INSERT INTO Appointment (Appointment_ID, Slot_ID, Patient_ID, Employee_ID) VALUES (?,?,?,?)')
      .run(id, slotId, patientId, slot.Employee_ID)      // Employee comes from the slot, never from input
    return id
  })
  res.status(201).json(apptById(id))
}))
app.put('/api/appointments/:id', h((req, res) => {       // reschedule (new slot) and/or change patient
  tx(() => {
    const cur = db.prepare('SELECT * FROM Appointment WHERE Appointment_ID = ?').get(req.params.id)
    if (!cur) throw notFound('appointment not found')
    if (db.prepare('SELECT 1 FROM Appointment_Request WHERE Appointment_ID = ?').get(req.params.id))
      throw conflict('update this booking through its appointment request')
    const patientId = req.body.patient_id ? str(req.body.patient_id, 'patient') : cur.Patient_ID
    const slotId = req.body.slot_id ? str(req.body.slot_id, 'slot') : cur.Slot_ID
    if (!db.prepare('SELECT 1 FROM Patient WHERE Patient_ID = ?').get(patientId)) throw bad('unknown patient')
    const slot = db.prepare('SELECT * FROM Time_Slot WHERE Slot_ID = ?').get(slotId)
    if (!slot) throw bad('unknown time slot')
    if (slotId !== cur.Slot_ID && slot.Date < today()) throw bad('that slot is in the past')
    assertNoPatientClash(patientId, slot, cur.Appointment_ID)
    db.prepare('UPDATE Appointment SET Slot_ID=?, Patient_ID=?, Employee_ID=? WHERE Appointment_ID=?')
      .run(slotId, patientId, slot.Employee_ID, cur.Appointment_ID)
  })
  res.json(apptById(req.params.id))
}))
app.delete('/api/appointments/:id', h((req, res) => {     // frees the slot again
  tx(() => {
    if (db.prepare('SELECT 1 FROM Appointment_Request WHERE Appointment_ID = ?').get(req.params.id))
      throw conflict('delete this booking through its appointment request')
    const r = db.prepare('DELETE FROM Appointment WHERE Appointment_ID = ?').run(req.params.id)
    if (!r.changes) throw notFound('appointment not found')
  })
  res.status(204).end()
}))

// ===== Patients
function patientBody(b) {
  const email = str(b.email, 'email')
  if (!email.includes('@')) throw bad('email looks invalid')
  const dob = str(b.date_of_birth, 'date of birth')
  if (!isDate(dob)) throw bad('date of birth must look like YYYY-MM-DD')
  if (dob >= today()) throw bad('date of birth must be in the past')
  return [str(b.name, 'name'), str(b.phone, 'phone'), email, dob, str(b.insurance_id, 'insurance ID')]
}
const PATIENT_SQL = `SELECT Patient_ID AS id, Name AS name, Phone AS phone, Email AS email,
  Date_of_Birth AS date_of_birth, Insurance_ID AS insurance_id FROM Patient`
app.get('/api/patients', h((req, res) => {
  const q = `%${(req.query.q || '').toString().trim()}%`
  res.json(db.prepare(`${PATIENT_SQL} WHERE Name LIKE ? OR Phone LIKE ? OR Email LIKE ? ORDER BY Name`).all(q, q, q))
}))
app.get('/api/patients/:id', h((req, res) => {
  const row = db.prepare(PATIENT_SQL + ' WHERE Patient_ID = ?').get(req.params.id)
  if (!row) throw notFound('patient not found'); res.json(row)
}))
app.post('/api/patients', h((req, res) => {
  const vals = patientBody(req.body)
  const id = tx(() => {
    const id = nextId('Patient')
    db.prepare('INSERT INTO Patient (Patient_ID, Name, Phone, Email, Date_of_Birth, Insurance_ID) VALUES (?,?,?,?,?,?)').run(id, ...vals)
    return id
  })
  res.status(201).json(db.prepare(PATIENT_SQL + ' WHERE Patient_ID = ?').get(id))
}))
app.put('/api/patients/:id', h((req, res) => {
  const vals = patientBody(req.body)
  const r = db.prepare('UPDATE Patient SET Name=?, Phone=?, Email=?, Date_of_Birth=?, Insurance_ID=? WHERE Patient_ID=?').run(...vals, req.params.id)
  if (!r.changes) throw notFound('patient not found')
  res.json(db.prepare(PATIENT_SQL + ' WHERE Patient_ID = ?').get(req.params.id))
}))
app.delete('/api/patients/:id', h((req, res) => {
  if (db.prepare('SELECT 1 FROM Appointment WHERE Patient_ID = ?').get(req.params.id))
    throw conflict('this patient has appointments - cancel them first')
  const r = db.prepare('DELETE FROM Patient WHERE Patient_ID = ?').run(req.params.id)
  if (!r.changes) throw notFound('patient not found')
  res.status(204).end()
}))

// ===== Staff (Employee)
function staffBody(b) {
  const email = str(b.email, 'email')
  if (!email.includes('@')) throw bad('email looks invalid')
  return [str(b.name, 'name'), str(b.phone, 'phone'), email, str(b.role, 'role')]
}
const STAFF_SQL = 'SELECT Employee_ID AS id, Name AS name, Phone AS phone, Email AS email, Role AS role FROM Employee'
app.get('/api/staff', h((req, res) => {
  res.json(req.query.role
    ? db.prepare(STAFF_SQL + ' WHERE Role = ? ORDER BY Name').all(req.query.role)
    : db.prepare(STAFF_SQL + ' ORDER BY Name').all())
}))
app.post('/api/staff', h((req, res) => {
  const vals = staffBody(req.body)
  const id = tx(() => {
    const id = nextId('Employee')
    db.prepare('INSERT INTO Employee (Employee_ID, Name, Phone, Email, Role) VALUES (?,?,?,?,?)').run(id, ...vals)
    return id
  })
  res.status(201).json(db.prepare(STAFF_SQL + ' WHERE Employee_ID = ?').get(id))
}))
app.put('/api/staff/:id', h((req, res) => {
  const r = db.prepare('UPDATE Employee SET Name=?, Phone=?, Email=?, Role=? WHERE Employee_ID=?').run(...staffBody(req.body), req.params.id)
  if (!r.changes) throw notFound('staff member not found')
  res.json(db.prepare(STAFF_SQL + ' WHERE Employee_ID = ?').get(req.params.id))
}))
app.delete('/api/staff/:id', h((req, res) => {
  if (db.prepare('SELECT 1 FROM Time_Slot WHERE Employee_ID = ?').get(req.params.id))
    throw conflict('this staff member still has time slots - delete those first')
  const r = db.prepare('DELETE FROM Employee WHERE Employee_ID = ?').run(req.params.id)
  if (!r.changes) throw notFound('staff member not found')
  res.status(204).end()
}))

// ===== Time slots
function slotBody(b) {
  const date = str(b.date, 'date'), start = str(b.start, 'start time'), end = str(b.end, 'end time')
  if (!isDate(date)) throw bad('date must look like YYYY-MM-DD')
  if (!isTime(start) || !isTime(end)) throw bad('times must look like HH:MM')
  if (end <= start) throw bad('end time must be after start time')
  return [date, start, end, str(b.room, 'room'), str(b.employee_id, 'staff member')]
}
app.get('/api/slots', h((req, res) => {
  const where = [], args = []
  if (req.query.open === '1') { where.push('a.Appointment_ID IS NULL', 't.Date >= ?'); args.push(today()) }
  if (req.query.date) { where.push('t.Date = ?'); args.push(req.query.date) }
  if (req.query.employee_id) { where.push('t.Employee_ID = ?'); args.push(req.query.employee_id) }
  if (req.query.role) { where.push('e.Role = ?'); args.push(req.query.role) }
  const sql = SLOT_SQL + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY t.Date, t.Start_Time, e.Name'
  res.json(db.prepare(sql).all(...args))
}))
app.post('/api/slots', h((req, res) => {
  const vals = slotBody(req.body)
  const id = tx(() => {
    if (!db.prepare('SELECT 1 FROM Employee WHERE Employee_ID = ?').get(vals[4])) throw bad('unknown staff member')
    const id = nextId('Time_Slot')
    db.prepare('INSERT INTO Time_Slot (Slot_ID, Date, Start_Time, End_Time, Room, Employee_ID) VALUES (?,?,?,?,?,?)').run(id, ...vals)
    return id
  })
  res.status(201).json(slotById(id))
}))
app.put('/api/slots/:id', h((req, res) => {
  const vals = slotBody(req.body)
  tx(() => {
    const cur = db.prepare('SELECT 1 FROM Time_Slot WHERE Slot_ID = ?').get(req.params.id)
    if (!cur) throw notFound('slot not found')
    if (db.prepare('SELECT 1 FROM Appointment_Request WHERE Slot_ID = ?').get(req.params.id))
      throw conflict('reschedule linked requests before changing this slot')
    if (!db.prepare('SELECT 1 FROM Employee WHERE Employee_ID = ?').get(vals[4])) throw bad('unknown staff member')
    // keep a booked appointment's Employee_ID in step with its slot
    db.pragma('defer_foreign_keys = ON')
    db.prepare('UPDATE Time_Slot SET Date=?, Start_Time=?, End_Time=?, Room=?, Employee_ID=? WHERE Slot_ID=?').run(...vals, req.params.id)
    db.prepare('UPDATE Appointment SET Employee_ID=? WHERE Slot_ID=?').run(vals[4], req.params.id)
  })
  res.json(slotById(req.params.id))
}))
app.delete('/api/slots/:id', h((req, res) => {
  if (db.prepare('SELECT 1 FROM Appointment WHERE Slot_ID = ?').get(req.params.id))
    throw conflict('this slot is booked - cancel the appointment first')
  const r = db.prepare('DELETE FROM Time_Slot WHERE Slot_ID = ?').run(req.params.id)
  if (!r.changes) throw notFound('slot not found')
  res.status(204).end()
}))

// ---------- errors + (optional) serve the built front end
app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }))
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message })
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid JSON' })
  console.error(err)
  res.status(500).json({ error: 'server error' })
})
const dist = path.join(here, '..', 'dist')
app.use(express.static(dist))
app.get('*', (req, res, next) => res.sendFile(path.join(dist, 'index.html'), e => e && next()))

const PORT = process.env.PORT || 3001
if (process.env.NODE_ENV !== 'test') app.listen(PORT, '127.0.0.1', () => console.log(`API on http://127.0.0.1:${PORT}`))
export { app, db }
