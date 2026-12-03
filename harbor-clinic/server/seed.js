import Database from 'better-sqlite3'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { DEMO_DOCTORS } from './demo-doctors.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const db = new Database(process.env.DB_PATH || path.join(here, 'clinic.db'), { fileMustExist: true })
db.pragma('foreign_keys = ON')

function nextId(table, column, prefix) {
  const last = db.prepare(`SELECT MAX(${column}) AS id FROM ${table}`).get().id
  const number = last ? Number(last.slice(1)) + 1 : 1
  if (!Number.isInteger(number) || number > 9999) throw new Error(`Cannot allocate ${table} ID`)
  return prefix + String(number).padStart(4, '0')
}

try {
  const added = db.transaction(() => {
    let count = 0
    for (const doctor of Object.values(DEMO_DOCTORS)) {
      const matches = db.prepare('SELECT * FROM Employee WHERE Email = ?').all(doctor.email)
      if (matches.length > 1 || (matches.length === 1 && (matches[0].Name !== doctor.name || matches[0].Role !== 'Doctor')))
        throw new Error(`Doctor email conflicts with existing staff: ${doctor.email}`)
      let employeeId = matches[0]?.Employee_ID
      if (!employeeId) {
        employeeId = nextId('Employee', 'Employee_ID', 'E')
        db.prepare('INSERT INTO Employee (Employee_ID, Name, Phone, Email, Role) VALUES (?,?,?,?,?)')
          .run(employeeId, doctor.name, doctor.phone, doctor.email, 'Doctor')
      }
      const startDate = new Date()
      startDate.setUTCHours(0, 0, 0, 0)
      for (let day = 1; day <= 30; day++) {
        const date = new Date(startDate)
        date.setUTCDate(date.getUTCDate() + day)
        if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue
        const dateText = date.toISOString().slice(0, 10)
        for (const hour of ['09', '10', '11', '14']) {
          const start = `${hour}:00`, end = `${hour}:30`
          const existing = db.prepare(`SELECT Slot_ID FROM Time_Slot
            WHERE Date = ? AND Start_Time = ? AND (Employee_ID = ? OR Room = ?)`)
            .all(dateText, start, employeeId, doctor.room)
          if (existing.length) {
            const same = db.prepare(`SELECT 1 FROM Time_Slot WHERE Date=? AND Start_Time=?
              AND End_Time=? AND Employee_ID=? AND Room=?`).get(dateText, start, end, employeeId, doctor.room)
            if (!same) throw new Error(`Detected slot conflicts with existing slot on ${dateText} at ${start}`)
            continue
          }
          const slotId = nextId('Time_Slot', 'Slot_ID', 'S')
          db.prepare('INSERT INTO Time_Slot (Slot_ID, Date, Start_Time, End_Time, Room, Employee_ID) VALUES (?,?,?,?,?,?)')
            .run(slotId, dateText, start, end, doctor.room, employeeId)
          count++
        }
      }
    }
    return count
  }).immediate()
  console.log(`Created ${added} demo/test time slots. No patients or appointments were created.`)
} finally {
  db.close()
}
