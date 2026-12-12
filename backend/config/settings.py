
from pathlib import Path
import sys
import environ

# BASE DIRECTORY AND ENVIRONMENT VARIABLES

BASE_DIR = Path(__file__).resolve().parent.parent

env = environ.Env(
    DEBUG=(bool, False),
)

environ.Env.read_env(BASE_DIR / ".env")

# SECURITY

SECRET_KEY = env("SECRET_KEY")
DEBUG = env.bool("DEBUG", default=False)

ALLOWED_HOSTS = env.list(
    "ALLOWED_HOSTS",
    default=[
        "localhost",
        "127.0.0.1",
        "church-attend-backend.onrender.com",
    ],
)

# APPLICATIONS

INSTALLED_APPS = [
    # Django built-in apps
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",

    # Third-party apps
    "corsheaders",
    "rest_framework",
    "drf_spectacular",

    # ChurchAttend apps
    "apps.accounts.apps.AccountsConfig",
    "apps.members.apps.MembersConfig",
    "apps.services.apps.ServicesConfig",
    "apps.attendance.apps.AttendanceConfig",
    "apps.church.apps.ChurchConfig",
]

# MIDDLEWARE

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

# DATABASE - NEON POSTGRESQL

DATABASES = {
    "default": env.db("DATABASE_URL"),
}

DATABASES["default"]["CONN_MAX_AGE"] = 600

# CUSTOM STAFF USER MODEL

AUTH_USER_MODEL = "accounts.StaffUser"

# DJANGO REST FRAMEWORK

REST_FRAMEWORK = {
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
}

# API DOCUMENTATION

SPECTACULAR_SETTINGS = {
    "TITLE": "ChurchAttend API",
    "DESCRIPTION": "Church attendance check-in API",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
}

# CORS CONFIGURATION

CORS_ALLOWED_ORIGINS = env.list(
    "CORS_ALLOWED_ORIGINS",
    default=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://church-attend-frontend.onrender.com",
    ],
)

CORS_ALLOW_CREDENTIALS = True

# CSRF CONFIGURATION

CSRF_TRUSTED_ORIGINS = env.list(
    "CSRF_TRUSTED_ORIGINS",
    default=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:8080",
        "http://127.0.0.1:8080",
        "https://church-attend-frontend.onrender.com",
    ],
)

# PRODUCTION COOKIE AND PROXY SETTINGS

SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG

SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

# FRONTEND CHECK-IN URL

FRONTEND_CHECKIN_URL = env(
    "FRONTEND_CHECKIN_URL",
    default=(
        "http://localhost:5173/check-in"
        if DEBUG
        else "https://church-attend-frontend.onrender.com/check-in"
    ),
)

# PASSWORD VALIDATION

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.NumericPasswordValidator",
    },
]

# LANGUAGE AND TIME

LANGUAGE_CODE = "en-us"
TIME_ZONE = "Africa/Accra"

USE_I18N = True
USE_TZ = True

# STATIC FILES

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# TEST DATABASE

if "test" in sys.argv:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "test_db.sqlite3",
        }
    }

# GOOGLE SHEETS CONFIGURATION

GOOGLE_SPREADSHEET_ID = env("GOOGLE_SPREADSHEET_ID")

GOOGLE_SPREADSHEET_ID_2026 = env(
    "GOOGLE_SPREADSHEET_ID_2026",
    default="",
)

GOOGLE_SHEETS_CREDENTIALS = BASE_DIR / env(
    "GOOGLE_SHEETS_CREDENTIALS",
    default="secrets/google-service-account.json",
)
