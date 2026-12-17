
import calendar
import logging
from datetime import date, timedelta

import gspread
from django.conf import settings
from django.utils import timezone

from .models import Attendance


logger = logging.getLogger(__name__)


# Attendance must remain in Neon for at least 24 hours.
ATTENDANCE_SYNC_DELAY_HOURS = 24


MONTH_TABS = [
    "Jan", "Feb", "Mar", "Apr",
    "May", "Jun", "Jul", "Aug",
    "Sept", "Oct", "Nov", "Dec",
]

DASHBOARD_TAB = "Analytics Dashboard"
RANKINGS_TAB = "Member Rankings"

MEMBER_ID_HEADER = "Member ID"
MEMBERSHIP_NUMBER_HEADER = "Membership No."
MEMBER_NAME_HEADER = "Member Name"
TOTAL_HEADER = "Total"

ATTENDANCE_MARK = "✓"


def get_google_spreadsheet(year):
    """Open the spreadsheet configured for the attendance year."""

    if year == 2027:
        spreadsheet_id = settings.GOOGLE_SPREADSHEET_ID
    else:
        spreadsheet_id = getattr(
            settings,
            f"GOOGLE_SPREADSHEET_ID_{year}",
            None,
        )

    if not spreadsheet_id:
        raise ValueError(
            f"No Google spreadsheet configured for {year}. "
            "Configure its spreadsheet ID before syncing."
        )

    credentials_file = settings.GOOGLE_SHEETS_CREDENTIALS

    if not credentials_file.exists():
        raise FileNotFoundError(
            f"Google credentials file not found: {credentials_file}"
        )

    client = gspread.service_account(
        filename=str(credentials_file)
    )

    return client.open_by_key(spreadsheet_id)


def get_or_create_worksheet(spreadsheet, title, rows=1000, cols=20):
    """Return a worksheet, creating it if necessary."""

    try:
        return spreadsheet.worksheet(title)
    except gspread.WorksheetNotFound:
        return spreadsheet.add_worksheet(
            title=title,
            rows=rows,
            cols=cols,
        )


def get_month_sundays(year, month):
    """Return all actual Sundays in a month."""

    month_calendar = calendar.monthcalendar(year, month)

    return [
        date(year, month, week[calendar.SUNDAY])
        for week in month_calendar
        if week[calendar.SUNDAY] != 0
    ]


def get_month_headers(year, month):
    """Build the monthly attendance headers."""

    sunday_headers = [
        sunday.isoformat()
        for sunday in get_month_sundays(year, month)
    ]

    return [
        MEMBER_ID_HEADER,
        MEMBERSHIP_NUMBER_HEADER,
        MEMBER_NAME_HEADER,
        *sunday_headers,
        TOTAL_HEADER,
    ]


def prepare_month_worksheet(spreadsheet, year, month):
    """Ensure a monthly worksheet exists with the correct headers."""

    tab_name = MONTH_TABS[month - 1]

    worksheet = get_or_create_worksheet(
        spreadsheet,
        tab_name,
        rows=1000,
        cols=20,
    )

    headers = get_month_headers(year, month)
    existing_headers = worksheet.row_values(1)

    if existing_headers != headers:
        worksheet.update(
            range_name=(
                f"A1:{gspread.utils.rowcol_to_a1(1, len(headers))}"
            ),
            values=[headers],
        )

    return worksheet, headers


def update_analytics(spreadsheet, year):
    """
    Recalculate the dashboard and member rankings
    using the monthly Google Sheets records.
    """

    today = timezone.localdate()

    member_records = {}
    sunday_totals = {}
    monthly_totals = []

    total_attendance = 0

    for month in range(1, 13):
        worksheet = spreadsheet.worksheet(
            MONTH_TABS[month - 1]
        )

        rows = worksheet.get_all_values()

        if not rows:
            continue

        headers = rows[0]
        month_total = 0
        month_sundays = 0

        for column_index, header in enumerate(headers):
            if column_index < 3 or header == TOTAL_HEADER:
                continue

            try:
                sunday_date = date.fromisoformat(header)
            except ValueError:
                continue

            if sunday_date > today:
                continue

            month_sundays += 1
            sunday_totals[sunday_date] = 0

        for row in rows[1:]:
            if len(row) < 3:
                continue

            member_id = row[0].strip()

            if not member_id:
                continue

            member_records.setdefault(
                member_id,
                {
                    "membership_number": row[1] if len(row) > 1 else "",
                    "member_name": row[2] if len(row) > 2 else "",
                    "dates": set(),
                },
            )

            for column_index, header in enumerate(headers):
                if column_index < 3 or header == TOTAL_HEADER:
                    continue

                try:
                    sunday_date = date.fromisoformat(header)
                except ValueError:
                    continue

                if sunday_date > today:
                    continue

                if (
                    len(row) > column_index
                    and row[column_index] == ATTENDANCE_MARK
                ):
                    member_records[member_id]["dates"].add(
                        sunday_date
                    )

                    sunday_totals[sunday_date] = (
                        sunday_totals.get(sunday_date, 0) + 1
                    )

                    month_total += 1

        total_attendance += month_total

        monthly_totals.append([
            calendar.month_name[month],
            month_total,
            month_sundays,
            round(month_total / month_sundays, 2)
            if month_sundays
            else 0,
        ])

    elapsed_sundays = len(sunday_totals)

    average_attendance = (
        round(total_attendance / elapsed_sundays, 2)
        if elapsed_sundays
        else 0
    )

    highest_sunday = (
        max(sunday_totals, key=sunday_totals.get)
        if sunday_totals
        else None
    )

    lowest_sunday = (
        min(sunday_totals, key=sunday_totals.get)
        if sunday_totals
        else None
    )

    dashboard = get_or_create_worksheet(
        spreadsheet,
        DASHBOARD_TAB,
        rows=50,
        cols=10,
    )

    dashboard_data = [
        [f"CHURCHATTEND {year} ANALYTICS"],
        [],
        ["Metric", "Value"],
        ["Total Attendance", total_attendance],
        ["Members Who Have Attended", len(member_records)],
        ["Sundays Held", elapsed_sundays],
        ["Average Attendance Per Sunday", average_attendance],
        [
            "Most Attended Sunday",
            highest_sunday.isoformat() if highest_sunday else "N/A",
        ],
        [
            "Highest Sunday Attendance",
            sunday_totals.get(highest_sunday, 0)
            if highest_sunday
            else 0,
        ],
        [
            "Least Attended Sunday",
            lowest_sunday.isoformat() if lowest_sunday else "N/A",
        ],
        [
            "Lowest Sunday Attendance",
            sunday_totals.get(lowest_sunday, 0)
            if lowest_sunday
            else 0,
        ],
        [],
        ["Monthly Attendance"],
        ["Month", "Total Attendance", "Sundays Held", "Average"],
        *monthly_totals,
    ]

    dashboard.clear()
    dashboard.update(
        range_name="A1",
        values=dashboard_data,
    )

    rankings = get_or_create_worksheet(
        spreadsheet,
        RANKINGS_TAB,
        rows=1000,
        cols=10,
    )

    ranking_data = [
        [f"MEMBER ATTENDANCE RANKINGS - {year}"],
        [],
        [
            "Rank",
            "Member ID",
            "Membership No.",
            "Member Name",
            "Attendance Count",
            "Attendance Percentage",
        ],
    ]

    sorted_members = sorted(
        member_records.items(),
        key=lambda item: (
            -len(item[1]["dates"]),
            item[1]["member_name"].lower(),
        ),
    )

    for rank, (member_id, member) in enumerate(
        sorted_members,
        start=1,
    ):
        attendance_count = len(member["dates"])

        percentage = (
            round(
                attendance_count / elapsed_sundays * 100,
                2,
            )
            if elapsed_sundays
            else 0
        )

        ranking_data.append([
            rank,
            member_id,
            member["membership_number"],
            member["member_name"],
            attendance_count,
            f"{percentage}%",
        ])

    rankings.clear()
    rankings.update(
        range_name="A1",
        values=ranking_data,
    )


def sync_attendance_record(attendance):
    """
    Write one attendance record to Google Sheets.

    Multiple services on the same Sunday produce one mark.
    Analytics are refreshed after the monthly sheet update.
    """

    local_date = timezone.localtime(
        attendance.check_in_time
    ).date()

    year = local_date.year
    month = local_date.month

    spreadsheet = get_google_spreadsheet(year)

    worksheet, headers = prepare_month_worksheet(
        spreadsheet,
        year,
        month,
    )

    date_header = local_date.isoformat()

    if date_header not in headers:
        raise ValueError(
            f"{date_header} is not an attendance column."
        )

    member_id = str(attendance.member_id)

    membership_number = (
        attendance.member.membership_number or ""
    )

    member_name = attendance.member.full_name

    member_ids = worksheet.col_values(1)

    try:
        row_number = member_ids.index(member_id) + 1
    except ValueError:
        row_number = len(member_ids) + 1

    if row_number == 1:
        row_number = 2

    date_column = headers.index(date_header) + 1
    total_column = len(headers)

    current_row = worksheet.row_values(row_number)

    sunday_count = len(headers) - 4

    existing_sunday_values = (
        current_row[3:3 + sunday_count]
        if current_row
        else []
    )

    existing_sunday_values += [
        ""
    ] * (sunday_count - len(existing_sunday_values))

    # Repeated syncs do not create duplicate Sunday marks.
    existing_sunday_values[date_column - 4] = ATTENDANCE_MARK

    total = sum(
        1
        for value in existing_sunday_values
        if value == ATTENDANCE_MARK
    )

    row_values = [
        member_id,
        membership_number,
        member_name,
        *existing_sunday_values,
        total,
    ]

    end_column = gspread.utils.rowcol_to_a1(
        row_number,
        total_column,
    )

    worksheet.update(
        range_name=f"A{row_number}:{end_column}",
        values=[row_values],
    )

    update_analytics(spreadsheet, year)

    return {
        "spreadsheet": spreadsheet.title,
        "worksheet": worksheet.title,
        "date": date_header,
        "member": member_name,
        "total_sundays": total,
        "analytics_updated": True,
    }


def sync_eligible_attendance():
    """
    Synchronize attendance records that have been in Neon
    for at least 24 hours.

    Pending and failed records are eligible.
    Records are deleted only after successful Google Sheets sync.

    AttendanceCheckIn records are deliberately not deleted.
    """

    cutoff_time = timezone.now() - timedelta(
        hours=ATTENDANCE_SYNC_DELAY_HOURS
    )

    eligible_records = (
        Attendance.objects
        .filter(
            check_in_time__lte=cutoff_time,
            sync_status__in=["pending", "failed"],
        )
        .select_related("member", "service")
        .order_by("check_in_time")
    )

    summary = {
        "eligible": eligible_records.count(),
        "synced": 0,
        "failed": 0,
        "deleted": 0,
        "errors": [],
    }

    for attendance in eligible_records.iterator():
        attendance.sync_attempts += 1
        attendance.last_sync_error = ""

        attendance.save(
            update_fields=[
                "sync_attempts",
                "last_sync_error",
            ]
        )

        try:
            result = sync_attendance_record(attendance)

            # Mark as synced before attempting deletion.
            attendance.sync_status = "synced"
            attendance.synced_at = timezone.now()
            attendance.last_sync_error = ""

            attendance.save(
                update_fields=[
                    "sync_status",
                    "synced_at",
                    "last_sync_error",
                ]
            )

            # Delete only after Google Sheets reports success.
            attendance.delete()

            summary["synced"] += 1
            summary["deleted"] += 1

            logger.info(
                "Attendance synced and deleted. "
                "Member ID: %s, Service ID: %s, Result: %s",
                attendance.member_id,
                attendance.service_id,
                result,
            )

        except Exception as exc:
            error_message = str(exc)[:500]

            attendance.sync_status = "failed"
            attendance.last_sync_error = error_message

            attendance.save(
                update_fields=[
                    "sync_status",
                    "last_sync_error",
                ]
            )

            summary["failed"] += 1
            summary["errors"].append({
                "attendance_id": attendance.pk,
                "error": error_message,
            })

            logger.exception(
                "Google Sheets attendance sync failed. "
                "Attendance ID: %s",
                attendance.pk,
            )

    return summary


def test_google_connection():
    """Test the configured 2027 spreadsheet connection."""

    spreadsheet = get_google_spreadsheet(2027)

    return {
        "title": spreadsheet.title,
        "worksheets": [
            worksheet.title
            for worksheet in spreadsheet.worksheets()
        ],
    }
