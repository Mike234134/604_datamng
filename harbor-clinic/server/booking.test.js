import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'

test('bookings persist patients and appointments and release slots on cancellation', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'clinic-booking-'))
  const dbPath = path.join(dir, 'clinic.db')
  const fixture = new Database(dbPath)
  fixture.exec(`
    CREATE TABLE Employee (Employee_ID TEXT PRIMARY KEY, Name TEXT NOT NULL, Phone TEXT NOT NULL UNIQUE, Email TEXT NOT NULL, Role TEXT NOT NULL);
    CREATE TABLE Patient (Patient_ID TEXT PRIMARY KEY, Name TEXT NOT NULL, Phone TEXT NOT NULL UNIQUE, Email TEXT NOT NULL, Date_of_Birth TEXT NOT NULL, Insurance_ID TEXT NOT NULL);
    CREATE TABLE Time_Slot (Slot_ID TEXT PRIMARY KEY, Date TEXT NOT NULL, Start_Time TEXT NOT NULL, End_Time TEXT NOT NULL, Room TEXT NOT NULL, Employee_ID TEXT NOT NULL,
      FOREIGN KEY (Employee_ID) REFERENCES Employee(Employee_ID), UNIQUE (Slot_ID, Employee_ID), UNIQUE (Employee_ID, Date, Start_Time), UNIQUE (Room, Date, Start_Time));
    CREATE TABLE Appointment (Appointment_ID TEXT PRIMARY KEY, Slot_ID TEXT NOT NULL UNIQUE, Patient_ID TEXT NOT NULL, Employee_ID TEXT NOT NULL,
      FOREIGN KEY (Patient_ID) REFERENCES Patient(Patient_ID), FOREIGN KEY (Slot_ID, Employee_ID) REFERENCES Time_Slot(Slot_ID, Employee_ID));
  `)
  fixture.close()
  const env = { ...process.env, DB_PATH: dbPath, NODE_ENV: 'test' }
  const seed = () => spawnSync(process.execPath, [fileURLToPath(new URL('./seedjs', import.meta.url))], { env, encoding: 'utf8' })
  const first = seed()
  assert.equal(first.status, 0, first.stderr)
  const second = seed()
  assert.equal(second.status, 0, second.stderr)
  assert.match(second.stdout, /Created 0 \/test time slots/)
  process.env.DB_PATH = dbPath
  process.env.NODE_ENV = 'test'
  const { app, db } = await import('./index.js')
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  const base = `http://127.0.0.1:${server.address().port}/api`
  const send = async (url, method = 'GET', body) => {
    const response = await fetch(base + url, {
      method, headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    return { status: response.status, data: response.status === 204 ? null : await response.json() }
  }
  try {
    const date = db.prepare('SELECT MIN(Date) AS date FROM Time_Slot').get().date
    const slots = (await send(`/demo-slots?doctor=lee&date=${date}`)).data
    assert.ok(slots.length >= 2)
    const patient = { name: 'Fictional Test', email: 'fictional@example.test', phone: '555-TEST',
      date_of_birth: '1990-01-01', insurance_id: 'TEST', doctor: 'lee', date, reason: 'Demo',
      slot_id: slots[0].id }
    const created = await send('/appointment-requests', 'POST', patient)
    assert.equal(created.status, 201)
    assert.ok(created.data.patient_id)
    assert.ok(created.data.appointment_id)
    assert.equal((await send(`/patients/${created.data.patient_id}`)).data.name, patient.name)
    assert.equal((await send(`/appointments/${created.data.appointment_id}`)).data.slot_id, patient.slot_id)
    assert.equal((await send('/appointment-requests', 'POST', { ...patient, phone: '555-OTHER' })).status, 409)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM Patient').get().n, 1)
    assert.equal((await send('/appointment-requests', 'POST', { ...patient, doctor: 'osei', slot_id: slots[1].id })).status, 400)
    assert.equal((await send('/appointment-requests', 'POST', { ...patient, name: 'Different', slot_id: slots[1].id })).status, 409)
    assert.equal((await send(`/appointment-requests/${created.data.id}`, 'PUT', { status: 'cancelled' })).status, 200)
    assert.equal((await send(`/appointments/${created.data.appointment_id}`)).status, 404)
    assert.ok((await send(`/demo-slots?doctor=lee&date=${date}`)).data.some(s => s.id === patient.slot_id))
    const confirmed = await send(`/appointment-requests/${created.data.id}`, 'PUT', { status: 'confirmed' })
    assert.equal(confirmed.status, 200)
    assert.ok(confirmed.data.appointment_id)
    assert.equal((await send(`/appointment-requests/${created.data.id}`, 'DELETE')).status, 204)
    assert.equal((await send(`/appointments/${confirmed.data.appointment_id}`)).status, 404)
    for (const doctor of ['lee', 'osei', 'ruiz']) {
      const available = (await send(`/demo-slots?doctor=${doctor}&date=${date}`)).data
      assert.ok(available.length >= 3)
      const booking = await send('/appointment-requests', 'POST', { ...patient, doctor, slot_id: available[0].id })
      assert.equal(booking.status, 201)
      const other = await send('/appointment-requests', 'POST', {
        ...patient, name: 'Other Fictional', email: 'other@example.test', phone: `555-${doctor}`,
        doctor, slot_id: available[1].id
      })
      assert.equal(other.status, 201)
      const id = booking.data.id
      const appointmentId = booking.data.appointment_id
      assert.equal((await send(`/appointment-requests/${id}`, 'PUT', { status: 'confirmed' })).data.status, 'confirmed')
      assert.equal((await send(`/appointment-requests/${id}`, 'PUT', { slot_id: available[1].id })).status, 409)
      assert.equal((await send(`/appointments/${appointmentId}`)).data.slot_id, available[0].id)
      const moved = await send(`/appointment-requests/${id}`, 'PUT', { slot_id: available[2].id })
      assert.equal(moved.status, 200)
      assert.equal(moved.data.slot_id, available[2].id)
      assert.equal(moved.data.start, available[2].start)
      assert.equal((await send(`/appointments/${appointmentId}`)).data.slot_id, available[2].id)
      assert.ok((await send(`/demo-slots?doctor=${doctor}&date=${date}`)).data.some(s => s.id === available[0].id))
      const laterDate = db.prepare('SELECT MIN(Date) AS date FROM Time_Slot WHERE Date > ?').get(date).date
      const laterSlot = (await send(`/demo-slots?doctor=${doctor}&date=${laterDate}`)).data[0]
      const movedAgain = await send(`/appointment-requests/${id}`, 'PUT', { slot_id: laterSlot.id })
      assert.equal(movedAgain.data.date, laterDate)
      assert.equal((await send(`/appointments/${appointmentId}`)).data.date, laterDate)
      assert.ok((await send(`/demo-slots?doctor=${doctor}&date=${date}`)).data.some(s => s.id === available[2].id))
      assert.equal((await send(`/appointments/${appointmentId}`, 'DELETE')).status, 409)
      assert.equal((await send(`/appointments/${appointmentId}`, 'PUT', { slot_id: available[0].id })).status, 409)
      assert.equal((await send(`/appointment-requests/${id}`, 'DELETE')).status, 204)
      assert.equal((await send(`/appointments/${appointmentId}`)).status, 404)
      assert.ok((await send(`/demo-slots?doctor=${doctor}&date=${laterDate}`)).data.some(s => s.id === laterSlot.id))
      assert.equal((await send(`/appointment-requests/${other.data.id}`, 'DELETE')).status, 204)
    }
  } finally {
    await new Promise(resolve => server.close(resolve))
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
