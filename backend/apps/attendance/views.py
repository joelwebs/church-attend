from datetime import date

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


def check_service_is_open(service):
    now = timezone.now()

    if service.status != "open":
        raise ValidationError(
            {"service": "This service is not open."}
        )

    if (
        service.attendance_start is None
        or service.attendance_end is None
        or not service.attendance_start <= now <= service.attendance_end
    ):
        raise ValidationError(
            {"service": "Attendance is currently closed."}
        )


def save_attendance(**kwargs):
    try:
        with transaction.atomic():
            return Attendance.objects.create(**kwargs)

    except IntegrityError:
        raise ValidationError(
            {
                "attendance": (
                    "This member has already checked in for this service."
                )
            }
        )


def validate_uuid_param(value, field_name):
    try:
        return UUIDField().run_validation(value)
    except ValidationError:
        raise ValidationError(
            {field_name: "Enter a valid UUID."}
        )


class PublicMemberSearchView(APIView):
    permission_classes = [AllowAny]

    def get(self, request):
        token = request.query_params.get("token")
        query = request.query_params.get("q", "").strip()

        validate_service_qr(token)

        if len(query) < 2:
            raise ValidationError(
                {"q": "Enter at least two characters to search."}
            )

        members = (
            Member.objects
            .filter(is_active=True)
            .filter(
                Q(first_name__icontains=query)
                | Q(last_name__icontains=query)
                | Q(other_names__icontains=query)
                | Q(membership_number__icontains=query)
            )
            .order_by("last_name", "first_name")[:10]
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


class SelfCheckInView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = SelfCheckInSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        data = serializer.validated_data

        qr_token = validate_service_qr(data["token"])

        try:
            member = Member.objects.get(
                pk=data["member_id"],
                is_active=True,
            )
        except Member.DoesNotExist:
            raise NotFound("Member not found or inactive.")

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

        return Response(
            {
                "message": "Attendance recorded successfully.",
                "attendance": AttendanceSerializer(attendance).data,
            },
            status=status.HTTP_201_CREATED,
        )


class AssistedCheckInView(APIView):
    permission_classes = [IsChurchStaff]

    def post(self, request):
        serializer = AssistedCheckInSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        data = serializer.validated_data

        try:
            member = Member.objects.get(
                pk=data["member_id"],
                is_active=True,
            )
        except Member.DoesNotExist:
            raise NotFound("Member not found or inactive.")

        try:
            service = Service.objects.get(pk=data["service_id"])
        except Service.DoesNotExist:
            raise NotFound("Service not found.")

        check_service_is_open(service)

        attendance = save_attendance(
            member=member,
            service=service,
            check_in_method="assisted",
            recorded_by=request.user,
            gps_verified=False,
        )

        return Response(
            {
                "message": "Assisted attendance recorded successfully.",
                "attendance": AttendanceSerializer(attendance).data,
            },
            status=status.HTTP_201_CREATED,
        )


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

        # Filter by service
        service_id = params.get("service")
        if service_id:
            service_id = validate_uuid_param(
                service_id,
                "service",
            )
            queryset = queryset.filter(service_id=service_id)

        # Filter by member
        member_id = params.get("member")
        if member_id:
            member_id = validate_uuid_param(
                member_id,
                "member",
            )
            queryset = queryset.filter(member_id=member_id)

        # Search member name, membership number or service name
        search = params.get("search", "").strip()

        if search:
            queryset = queryset.filter(
                Q(member__first_name__icontains=search)
                | Q(member__last_name__icontains=search)
                | Q(member__other_names__icontains=search)
                | Q(member__membership_number__icontains=search)
                | Q(service__name__icontains=search)
            )

        # Filter by check-in method
        method = params.get("method")

        if method:
            valid_methods = dict(Attendance.CHECK_IN_METHODS)

            if method not in valid_methods:
                raise ValidationError(
                    {
                        "method": (
                            "Choose either 'self' or 'assisted'."
                        )
                    }
                )

            queryset = queryset.filter(check_in_method=method)

        # Filter by Google Sheets synchronization status
        sync_status = params.get("sync_status")

        if sync_status:
            valid_statuses = dict(Attendance.SYNC_STATUS)

            if sync_status not in valid_statuses:
                raise ValidationError(
                    {
                        "sync_status": (
                            "Choose pending, synced or failed."
                        )
                    }
                )

            queryset = queryset.filter(sync_status=sync_status)

        # Filter by start date
        date_from_value = params.get("date_from")

        if date_from_value:
            date_from = parse_date(date_from_value)

            if date_from is None:
                raise ValidationError(
                    {"date_from": "Use YYYY-MM-DD format."}
                )

            queryset = queryset.filter(
                check_in_time__date__gte=date_from
            )

        # Filter by end date
        date_to_value = params.get("date_to")

        if date_to_value:
            date_to = parse_date(date_to_value)

            if date_to is None:
                raise ValidationError(
                    {"date_to": "Use YYYY-MM-DD format."}
                )

            if date_from_value and date_from > date_to:
                raise ValidationError(
                    {
                        "date_to": (
                            "End date cannot be earlier than start date."
                        )
                    }
                )

            queryset = queryset.filter(
                check_in_time__date__lte=date_to
            )

        # Filter by month, e.g. 2026-11
        month = params.get("month")

        if month:
            try:
                year, month_number = map(int, month.split("-"))
                date(year, month_number, 1)
            except (ValueError, TypeError):
                raise ValidationError(
                    {"month": "Use YYYY-MM format, for example 2026-11."}
                )

            queryset = queryset.filter(
                check_in_time__year=year,
                check_in_time__month=month_number,
            )

        return queryset
