
from datetime import date
import logging

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone
from django.utils.dateparse import parse_date

from rest_framework import status, viewsets
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.fields import UUIDField
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.members.models import Member
from apps.services.models import Service

from .models import Attendance
from .permissions import IsChurchStaff

from .serializers import (
    AttendanceSerializer,
    AssistedCheckInSerializer,
    SelfCheckInSerializer,
)

from .utils import (
    validate_service_qr,
    verify_church_location,
)

from .google_sheets import sync_attendance_record


logger = logging.getLogger(__name__)


# =========================================================
# SERVICE VALIDATION
# =========================================================

def check_service_is_open(service):
    now = timezone.now()

    if service.status != "open":
        raise ValidationError({
            "service": "This service is not open."
        })

    if (
        service.attendance_start is None
        or service.attendance_end is None
        or not service.attendance_start <= now <= service.attendance_end
    ):
        raise ValidationError({
            "service": "Attendance is currently closed."
        })


# =========================================================
# ATTENDANCE CREATION AND GOOGLE SHEETS SYNCHRONIZATION
# =========================================================

def save_attendance(**kwargs):
    """
    Create attendance in Neon.

    Synchronize attendance with Google Sheets.

    Delete the Neon record only after successful synchronization.

    If synchronization fails, retain the record for retry.
    """

    logger.info("Attendance creation started.")

    # Step 1: Create attendance.
    try:
        with transaction.atomic():
            attendance = Attendance.objects.create(**kwargs)

    except IntegrityError:
        logger.warning("Duplicate attendance attempt.")

        raise ValidationError({
            "attendance": (
                "This member has already checked in for this service."
            )
        })

    logger.info(
        "Attendance created: %s",
        attendance.id,
    )

    # Step 2: Increase synchronization attempts.
    attendance.sync_attempts += 1

    attendance.save(
        update_fields=["sync_attempts"]
    )

    # Step 3: Synchronize with Google Sheets.
    try:
        logger.info(
            "Starting Google Sheets synchronization: %s",
            attendance.id,
        )

        sync_result = sync_attendance_record(attendance)

        logger.info(
            "Google Sheets synchronization result: %s",
            sync_result,
        )

    except Exception as error:
        logger.exception(
            "Google Sheets synchronization failed: %s",
            attendance.id,
        )

        attendance.sync_status = "failed"
        attendance.last_sync_error = str(error)

        attendance.save(
            update_fields=[
                "sync_status",
                "last_sync_error",
            ]
        )

        # Keep the attendance record in Neon.
        return attendance

    # Step 4: Mark successful synchronization.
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

    # Step 5: Delete Neon record after successful sync.
    try:
        deleted_id = attendance.id

        attendance.delete()

        logger.info(
            "Attendance deleted after successful synchronization: %s",
            deleted_id,
        )

    except Exception as error:
        logger.exception(
            "Neon attendance deletion failed: %s",
            attendance.id,
        )

        attendance.sync_status = "failed"
        attendance.last_sync_error = (
            "Google Sheets synchronization succeeded, "
            f"but Neon deletion failed: {error}"
        )

        attendance.save(
            update_fields=[
                "sync_status",
                "last_sync_error",
            ]
        )

    return attendance


# =========================================================
# UUID VALIDATION
# =========================================================

def validate_uuid_param(value, field_name):
    try:
        return UUIDField().run_validation(value)

    except ValidationError:
        raise ValidationError({
            field_name: "Enter a valid UUID."
        })


# =========================================================
# PUBLIC MEMBER SEARCH FOR QR CHECK-IN
# =========================================================

class PublicMemberSearchView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        token = request.query_params.get("token")
        query = request.query_params.get("q", "").strip()

        validate_service_qr(token)

        if len(query) < 2:
            raise ValidationError({
                "q": "Enter at least two characters to search."
            })

        members = (
            Member.objects
            .filter(
                is_active=True,
                is_deleted=False,
            )
            .filter(
                Q(first_name__icontains=query)
                | Q(last_name__icontains=query)
                | Q(other_names__icontains=query)
                | Q(membership_number__icontains=query)
            )
            .order_by(
                "last_name",
                "first_name",
            )[:10]
        )

        results = [
            {
                "id": member.pk,
                "full_name": member.full_name,
            }
            for member in members
        ]

        return Response(
            results,
            status=status.HTTP_200_OK,
        )


# =========================================================
# PUBLIC SELF CHECK-IN
# =========================================================

class SelfCheckInView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        logger.info("Self check-in request received.")

        serializer = SelfCheckInSerializer(
            data=request.data
        )

        serializer.is_valid(
            raise_exception=True
        )

        data = serializer.validated_data

        # Validate QR token.
        qr_token = validate_service_qr(
            data["token"]
        )

        # Find active member.
        try:
            member = Member.objects.get(
                pk=data["member_id"],
                is_active=True,
                is_deleted=False,
            )

        except Member.DoesNotExist:
            raise NotFound(
                "Member not found or inactive."
            )

        # Verify GPS location.
        verify_church_location(
            latitude=data["latitude"],
            longitude=data["longitude"],
            accuracy=data["accuracy_meters"],
        )

        # Record attendance.
        attendance = save_attendance(
            member=member,
            service=qr_token.service,
            check_in_method="self",
            recorded_by=None,
            gps_verified=True,
            latitude=data["latitude"],
            longitude=data["longitude"],
            gps_accuracy_meters=data["accuracy_meters"],
        )

        if attendance.sync_status == "failed":
            message = (
                "Attendance recorded, but Google Sheets "
                "synchronization failed. The record has "
                "been retained for retry."
            )
        else:
            message = "Attendance recorded successfully."

        return Response(
            {
                "message": message,
                "attendance": AttendanceSerializer(
                    attendance
                ).data,
            },
            status=status.HTTP_201_CREATED,
        )


# =========================================================
# ASSISTED SINGLE AND BULK CHECK-IN
# =========================================================

class AssistedCheckInView(APIView):
    permission_classes = [IsChurchStaff]

    def post(self, request):
        logger.info(
            "Assisted check-in request received from %s",
            request.user,
        )

        serializer = AssistedCheckInSerializer(
            data=request.data
        )

        serializer.is_valid(
            raise_exception=True
        )

        data = serializer.validated_data

        # Find service.
        try:
            service = Service.objects.get(
                pk=data["service_id"]
            )

        except Service.DoesNotExist:
            raise NotFound("Service not found.")

        # Ensure attendance is currently open.
        check_service_is_open(service)

        member_ids = data["member_ids"]

        # Validate every selected member before processing.
        members = list(
            Member.objects.filter(
                pk__in=member_ids,
                is_active=True,
                is_deleted=False,
            )
        )

        members_by_id = {
            str(member.pk): member
            for member in members
        }

        invalid_ids = [
            str(member_id)
            for member_id in member_ids
            if str(member_id) not in members_by_id
        ]

        if invalid_ids:
            raise ValidationError({
                "members": (
                    "Some selected members do not exist, "
                    "are inactive, or have been archived."
                ),
                "invalid_member_ids": invalid_ids,
            })

        results = []

        # Process each member independently.
        for member_id in member_ids:
            member = members_by_id[str(member_id)]

            try:
                attendance = save_attendance(
                    member=member,
                    service=service,
                    check_in_method="assisted",
                    recorded_by=request.user,
                    gps_verified=False,
                )

                sync_failed = (
                    attendance.sync_status == "failed"
                )

                results.append({
                    "member_id": str(member.pk),
                    "member_name": member.full_name,
                    "status": "recorded",
                    "sync_status": (
                        "failed" if sync_failed else "synced"
                    ),
                    "message": (
                        "Attendance recorded, but Google Sheets "
                        "synchronization failed. The record was retained."
                        if sync_failed
                        else "Attendance recorded successfully."
                    ),
                })

            except ValidationError:
                # Duplicate attendance should not stop
                # other members from being processed.
                results.append({
                    "member_id": str(member.pk),
                    "member_name": member.full_name,
                    "status": "duplicate",
                    "message": (
                        "This member has already checked in "
                        "for this service."
                    ),
                })

            except Exception:
                logger.exception(
                    "Bulk assisted check-in failed for member %s",
                    member.pk,
                )

                results.append({
                    "member_id": str(member.pk),
                    "member_name": member.full_name,
                    "status": "error",
                    "message": (
                        "An unexpected error occurred."
                    ),
                })

        # Calculate results.
        recorded = sum(
            result["status"] == "recorded"
            for result in results
        )

        duplicates = sum(
            result["status"] == "duplicate"
            for result in results
        )

        errors = sum(
            result["status"] == "error"
            for result in results
        )

        return Response(
            {
                "message": "Bulk assisted check-in completed.",
                "total_selected": len(member_ids),
                "recorded": recorded,
                "duplicates": duplicates,
                "errors": errors,
                "results": results,
            },
            status=status.HTTP_200_OK,
        )


# =========================================================
# ATTENDANCE RECORDS
# =========================================================

class AttendanceViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = AttendanceSerializer
    permission_classes = [IsChurchStaff]

    queryset = Attendance.objects.select_related(
        "member",
        "service",
        "recorded_by",
    ).all()

    def get_queryset(self):
        queryset = super().get_queryset()

        params = self.request.query_params

        # -------------------------------------------------
        # Filter by service.
        # -------------------------------------------------

        service_id = params.get("service")

        if service_id:
            service_id = validate_uuid_param(
                service_id,
                "service",
            )

            queryset = queryset.filter(
                service_id=service_id
            )

        # -------------------------------------------------
        # Filter by member.
        # -------------------------------------------------

        member_id = params.get("member")

        if member_id:
            member_id = validate_uuid_param(
                member_id,
                "member",
            )

            queryset = queryset.filter(
                member_id=member_id
            )

        # -------------------------------------------------
        # Search member or service.
        # -------------------------------------------------

        search = params.get(
            "search",
            "",
        ).strip()

        if search:
            queryset = queryset.filter(
                Q(member__first_name__icontains=search)
                | Q(member__last_name__icontains=search)
                | Q(member__other_names__icontains=search)
                | Q(member__membership_number__icontains=search)
                | Q(service__name__icontains=search)
            )

        # -------------------------------------------------
        # Filter by check-in method.
        # -------------------------------------------------

        method = params.get("method")

        if method:
            valid_methods = dict(
                Attendance.CHECK_IN_METHODS
            )

            if method not in valid_methods:
                raise ValidationError({
                    "method": (
                        "Choose either 'self' or 'assisted'."
                    )
                })

            queryset = queryset.filter(
                check_in_method=method
            )

        # -------------------------------------------------
        # Filter by synchronization status.
        # -------------------------------------------------

        sync_status = params.get("sync_status")

        if sync_status:
            valid_statuses = dict(
                Attendance.SYNC_STATUS
            )

            if sync_status not in valid_statuses:
                raise ValidationError({
                    "sync_status": (
                        "Choose pending, synced or failed."
                    )
                })

            queryset = queryset.filter(
                sync_status=sync_status
            )

        # -------------------------------------------------
        # Filter by start date.
        # -------------------------------------------------

        date_from_value = params.get("date_from")
        date_from = None

        if date_from_value:
            date_from = parse_date(
                date_from_value
            )

            if date_from is None:
                raise ValidationError({
                    "date_from": "Use YYYY-MM-DD format."
                })

            queryset = queryset.filter(
                check_in_time__date__gte=date_from
            )

        # -------------------------------------------------
        # Filter by end date.
        # -------------------------------------------------

        date_to_value = params.get("date_to")

        if date_to_value:
            date_to = parse_date(
                date_to_value
            )

            if date_to is None:
                raise ValidationError({
                    "date_to": "Use YYYY-MM-DD format."
                })

            if date_from and date_from > date_to:
                raise ValidationError({
                    "date_to": (
                        "End date cannot be earlier than start date."
                    )
                })

            queryset = queryset.filter(
                check_in_time__date__lte=date_to
            )

        # -------------------------------------------------
        # Filter by month.
        # Example: 2026-11
        # -------------------------------------------------

        month = params.get("month")

        if month:
            try:
                year, month_number = map(
                    int,
                    month.split("-"),
                )

                date(
                    year,
                    month_number,
                    1,
                )

            except (ValueError, TypeError):
                raise ValidationError({
                    "month": (
                        "Use YYYY-MM format, "
                        "for example 2026-11."
                    )
                })

            queryset = queryset.filter(
                check_in_time__year=year,
                check_in_time__month=month_number,
            )

        return queryset
