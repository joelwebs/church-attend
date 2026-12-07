# ChurchAttend

**Open-source church attendance management and check-in system.**

ChurchAttend is a web-based application designed to help churches manage members, organize services, record attendance, and monitor participation. It supports QR-code-based self-check-in with GPS location verification, as well as assisted check-in by authorized church staff.

## Features

- **Member Management** – Register, view, update, and manage church members.
- **Service Management** – Create and manage church services and attendance sessions.
- **QR Code Check-in** – Generate service-specific QR codes for attendance.
- **GPS Location Verification** – Verify a member's location against the registered church location.
- **Self Check-in** – Allow members to check in without creating an account.
- **Assisted Check-in** – Allow authorized church staff to record attendance on behalf of members.
- **Attendance Management** – Search, filter, and review attendance records.
- **Google Sheets Integration** – Synchronize attendance records with Google Sheets.
- **Dashboard and Analytics** – View attendance information and participation statistics.
- **Church Settings** – Configure church location and GPS verification requirements.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Styling | CSS |
| Backend | Python, Django, Django REST Framework |
| Database | PostgreSQL (Neon) |
| Attendance Synchronization | Google Sheets API |
| Icons | Lucide React |

## Project Structure

```text
church-attend/
├── backend/
│   ├── accounts/
│   ├── attendance/
│   ├── church/
│   ├── members/
│   ├── services/
│   └── manage.py
│
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── api/
│   │   ├── components/
│   │   ├── pages/
│   │   └── ...
│   └── package.json
│
└── README.md