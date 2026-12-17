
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

from .models import Attendance, AttendanceCheckIn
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

from .google_sheets import sync_eligible_attendance


logger = logging.getLogger(__name__)


# =========================================================
# AUTOMATIC GOOGLE SHEETS SYNCHRONIZATION
# =========================================================

def trigger_attendance_sync():
    """
    Attempt to synchronize attendance records that have
    remained in Neon for at least 24 hours.

    Synchronization failures must never interrupt check-in
    or attendance-list requests.
    """

    try:
        result = sync_eligible_attendance()

        if result["eligible"]:
            logger.info(
                "Attendance synchronization completed: %s",
                result,
            )

        return result

    except Exception:
        logger.exception(
            "Automatic attendance synchronization could not run."
        )
        return None


# =========================================================
# DUPLICATE ATTENDANCE EXCEPTION
# =========================================================

class DuplicateAttendanceError(ValidationError):
    """Raised when a member attempts to check in twice."""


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
# ATTENDANCE CREATION
# =========================================================

def save_attendance(**kwargs):
    """
    Create attendance in Neon.

    Attendance remains in Neon for at least 24 hours.

    AttendanceCheckIn permanently prevents duplicate
    check-ins after the temporary Attendance record
    has been synchronized and deleted.
    """

    logger.info("Attendance creation started.")

    member = kwargs.get("member")
    service = kwargs.get("service")

    if member is None or service is None:
        raise ValidationError({
            "attendance": "Member and service are required."
        })

    try:
        with transaction.atomic():

            AttendanceCheckIn.objects.create(
                member=member,
                service=service,
            )

            attendance = Attendance.objects.create(
                **kwargs,
                sync_status="pending",
            )

    except IntegrityError as exc:
        logger.warning(
            "Duplicate attendance attempt: member=%s service=%s",
            member.pk,
            service.pk,
        )

        raise DuplicateAttendanceError({
            "attendance": (
                "This member has already checked in for this service."
            )
        }) from exc

    logger.info(
        "Attendance saved as pending: %s",
        attendance.pk,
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

        qr_token = validate_service_qr(
            data["token"]
        )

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

        verify_church_location(
            latitude=data["latitude"],
            longitude=data["longitude"],
            accuracy=data["accuracy_meters"],
        )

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

        # Try syncing older eligible records.
        trigger_attendance_sync()

        return Response(
            {
                "message": (
                    "Attendance recorded successfully. "
                    "Google Sheets synchronization will take "
                    "place after at least 24 hours."
                ),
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

        try:
            service = Service.objects.get(
                pk=data["service_id"]
            )

        except Service.DoesNotExist:
            raise NotFound("Service not found.")

        check_service_is_open(service)

        member_ids = data["member_ids"]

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

                results.append({
                    "member_id": str(member.pk),
                    "member_name": member.full_name,
                    "status": "recorded",
                    "sync_status": attendance.sync_status,
                    "message": (
                        "Attendance recorded successfully. "
                        "Synchronization will take place "
                        "after at least 24 hours."
                    ),
                })

            except DuplicateAttendanceError:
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
                    "message": "An unexpected error occurred.",
                })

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

        # Try syncing older eligible records after bulk check-in.
        trigger_attendance_sync()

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

    def list(self, request, *args, **kwargs):
        """
        Trigger synchronization when staff open
        the attendance records page.
        """

        trigger_attendance_sync()

        return super().list(
            request,
            *args,
            **kwargs,
        )

    def get_queryset(self):
        queryset = super().get_queryset()

        params = self.request.query_params

        # Filter by service.
        service_id = params.get("service")

        if service_id:
            service_id = validate_uuid_param(
                service_id,
                "service",
            )

            queryset = queryset.filter(
                service_id=service_id
            )

        # Filter by member.
        member_id = params.get("member")

        if member_id:
            member_id = validate_uuid_param(
                member_id,
                "member",
            )

            queryset = queryset.filter(
                member_id=member_id
            )

        # Search member or service.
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

        # Filter by check-in method.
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

        # Filter by synchronization status.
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

        # Filter by start date.
        date_from_value = params.get("date_from")
        date_from = None

        if date_from_value:
            date_from = parse_date(date_from_value)

            if date_from is None:
                raise ValidationError({
                    "date_from": "Use YYYY-MM-DD format."
                })

            queryset = queryset.filter(
                check_in_time__date__gte=date_from
            )

        # Filter by end date.
        date_to_value = params.get("date_to")

        if date_to_value:
            date_to = parse_date(date_to_value)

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

        # Filter by month. Example: 2026-11.
        month = params.get("month")

        if month:
            try:
                year, month_number = map(
                    int,
                    month.split("-"),
                )

                date(year, month_number, 1)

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
