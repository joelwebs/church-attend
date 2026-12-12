
from django.contrib.auth import authenticate, login, logout
from django.views.decorators.csrf import ensure_csrf_cookie, csrf_protect
from django.views.decorators.http import require_GET
from django.views.decorators.cache import never_cache
from django.http import JsonResponse
from django.utils.decorators import method_decorator

from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.authentication import SessionAuthentication

from .serializers import StaffUserSerializer


# --------------------------------------------------
# CSRF TOKEN ENDPOINT
# --------------------------------------------------

@never_cache
@ensure_csrf_cookie
@require_GET
def csrf_token(request):
    response = JsonResponse({
        "detail": "CSRF cookie set"
    })

    response["Cache-Control"] = (
        "no-store, no-cache, must-revalidate, max-age=0"
    )
    response["Pragma"] = "no-cache"

    return response


# --------------------------------------------------
# STAFF LOGIN
# --------------------------------------------------

@method_decorator(csrf_protect, name="dispatch")
class StaffLoginView(APIView):
    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request):
        username = request.data.get("username", "").strip()
        password = request.data.get("password", "")

        user = authenticate(
            request,
            username=username,
            password=password,
        )

        if user is None or not user.is_active:
            return Response(
                {"detail": "Invalid username or password."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if user.role not in ["pastor", "media_team"]:
            return Response(
                {"detail": "You do not have staff access."},
                status=status.HTTP_403_FORBIDDEN,
            )

        login(request, user)

        return Response(
            StaffUserSerializer(user).data,
            status=status.HTTP_200_OK,
        )


# --------------------------------------------------
# CURRENT STAFF
# --------------------------------------------------

class CurrentStaffView(APIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if request.user.role not in ["pastor", "media_team"]:
            return Response(
                {"detail": "You do not have staff access."},
                status=status.HTTP_403_FORBIDDEN,
            )

        return Response(
            StaffUserSerializer(request.user).data
        )


# --------------------------------------------------
# STAFF LOGOUT
# --------------------------------------------------

class StaffLogoutView(APIView):
    authentication_classes = [SessionAuthentication]
    permission_classes = [IsAuthenticated]

    def post(self, request):
        logout(request)

        return Response(
            status=status.HTTP_204_NO_CONTENT
        )
