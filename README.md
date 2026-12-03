# Harbor Street Clinic

React (Vite) app: patient site + doctor admin portal.

    npm install
    npm run dev      # http://localhost:5173
    npm run build    # production build in dist/

Patient site: `/`  ·  Doctor sign in: `/#admin`
Demo login: dr.lee@harborstreet.test / demo1234

## REST API

The Express API uses the SQLite database at `server/clinic.db` by default. In a
second terminal, install its dependencies and start it:

    npm --prefix server install
    npm run api       # http://localhost:3001

Set `DB_PATH` to use a different SQLite file, or `PORT` to change the API port.
To create fictional doctors and demo/test time slots for the next 30 days, run
`npm --prefix server run seed:demo`. This creates no patients or appointments;
run it again when more future demo slots are needed. Use fictional patient data
only. Slots are test data, not real clinic availability.

The patient booking form and doctor admin page use the API-backed
`/api/appointment-requests` resource. Booking a demo slot creates a `Patient`
and an `Appointment` (or reuses the patient if all submitted details match).
Cancelling the request frees the slot. Existing requests created before slot
booking remain requests and cannot be automatically turned into patients or
appointments without the missing details.

On the doctor dashboard, confirm or cancel a request, reschedule it to an
available slot for the same doctor, or delete it. Cancelling and deleting
release the reserved slot. Older requests without patient details cannot be
scheduled or confirmed until those details are supplied. Manage linked
appointments through `/api/appointment-requests`, not `/api/appointments`,
so their request and slot stay in sync.

The database is `server/clinic.db` unless `DB_PATH` is set. Refresh the Patient
table in your database viewer and ensure it opens that same file. SQLite WAL
mode may keep recent changes in `clinic.db-wal`; the database viewer must read
the database alongside its WAL file.

The API also supports CRUD for patients
(`/api/patients`), staff (`/api/staff`), time slots (`/api/slots`), and booked
appointments (`/api/appointments`). Each collection supports `GET` and `POST`;
individual records support `GET`, `PUT`, and `DELETE`. List endpoints accept
the filters implemented in `server/index.js`.

## Before real use
Doctor login is demo-only (hard-coded password). The API currently has no
authentication, so keep it local and do not expose it to the internet. Patient
data needs HIPAA (or local) compliance before real use.
