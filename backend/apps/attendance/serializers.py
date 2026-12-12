
from decimal import Decimal

from rest_framework import serializers

from .models import Attendance


class SelfCheckInSerializer(serializers.Serializer):
    token = serializers.CharField(
        max_length=200,
        trim_whitespace=True,
    )

    member_id = serializers.UUIDField()

    latitude = serializers.DecimalField(
        max_digits=10,
        decimal_places=7,
        min_value=Decimal("-90"),
        max_value=Decimal("90"),
    )

    longitude = serializers.DecimalField(
        max_digits=10,
        decimal_places=7,
        min_value=Decimal("-180"),
        max_value=Decimal("180"),
    )

    accuracy_meters = serializers.DecimalField(
        max_digits=8,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )


class AssistedCheckInSerializer(serializers.Serializer):
    service_id = serializers.UUIDField()

    member_id = serializers.UUIDField(
        required=False,
    )

    member_ids = serializers.ListField(
        child=serializers.UUIDField(),
        required=False,
        min_length=1,
        max_length=100,
    )

    def validate(self, attrs):
        member_id = attrs.get("member_id")
        member_ids = attrs.get("member_ids")

        if bool(member_id) == bool(member_ids):
            raise serializers.ValidationError(
                "Provide either member_id or member_ids."
            )

        if member_id:
            attrs["member_ids"] = [member_id]

        member_ids = attrs["member_ids"]

        if len(member_ids) != len(set(member_ids)):
            raise serializers.ValidationError({
                "member_ids": "Duplicate members were selected."
            })

        return attrs


class AttendanceSerializer(serializers.ModelSerializer):
    member_name = serializers.CharField(
        source="member.full_name",
        read_only=True,
    )

    service_name = serializers.CharField(
        source="service.name",
        read_only=True,
    )

    class Meta:
        model = Attendance

        fields = [
            "id",
            "member",
            "member_name",
            "service",
            "service_name",
            "check_in_method",
            "recorded_by",
            "check_in_time",
            "gps_verified",
            "gps_accuracy_meters",
            "sync_status",
            "synced_at",
            "sync_attempts",
            "created_at",
        ]

        read_only_fields = fields
