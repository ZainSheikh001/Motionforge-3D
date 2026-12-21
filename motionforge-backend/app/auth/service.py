from datetime import datetime, timedelta
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
import bcrypt
from jose import JWTError, jwt
from app.config import settings


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(plain: str, hashed: str) -> bool:
    pw = plain.encode("utf-8")
    if len(pw) > 72:          # no stored password can be longer (bcrypt ≥ 5 would raise → 500)
        return False
    return bcrypt.checkpw(pw, hashed.encode("utf-8"))


def create_access_token(data: dict) -> str:
    payload = data.copy()
    payload["exp"] = datetime.utcnow() + timedelta(minutes=settings.access_token_expire_minutes)
    return jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)


def create_reset_token(email: str) -> str:
    payload = {
        "sub": email,
        "type": "reset",
        "exp": datetime.utcnow() + timedelta(minutes=settings.reset_token_expire_minutes),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=settings.algorithm)


def verify_token(token: str) -> dict | None:
    try:
        return jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
    except JWTError:
        return None


def verify_reset_token(token: str) -> str | None:
    payload = verify_token(token)
    if payload and payload.get("type") == "reset":
        return payload.get("sub")
    return None


def send_reset_email(to_email: str, reset_token: str) -> None:
    reset_link = f"{settings.frontend_url}/reset-password?token={reset_token}"

    if not settings.smtp_user or not settings.smtp_password or settings.smtp_user == "your_gmail@gmail.com":
        print(f"[DEV] Password reset link for {to_email}: {reset_link}")
        return

    print(f"[EMAIL] Attempting SMTP send via {settings.smtp_host}:{settings.smtp_port} as {settings.smtp_user}")

    msg = MIMEMultipart("alternative")
    msg["Subject"] = "Reset your MotionForge 3D password"
    msg["From"] = settings.from_email or settings.smtp_user
    msg["To"] = to_email

    html = f"""
    <html>
    <body style="font-family: Arial, sans-serif; background:#0F172A; color:#F8FAFC; padding:40px;">
      <div style="max-width:480px; margin:0 auto; background:#1E293B; border-radius:12px; padding:32px;">
        <h2 style="color:#1A56DB; margin-top:0;">MotionForge 3D</h2>
        <h3 style="color:#F8FAFC;">Reset your password</h3>
        <p style="color:#94A3B8;">Click the button below to reset your password. This link expires in 30 minutes.</p>
        <a href="{reset_link}"
           style="display:inline-block; background:#1A56DB; color:#fff; padding:12px 28px;
                  border-radius:8px; text-decoration:none; font-weight:600; margin:16px 0;">
          Reset Password
        </a>
        <p style="color:#64748B; font-size:12px; margin-top:24px;">
          If you didn't request this, you can safely ignore this email.
        </p>
      </div>
    </body>
    </html>
    """

    msg.attach(MIMEText(html, "html"))

    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port) as server:
            server.starttls()
            server.login(settings.smtp_user, settings.smtp_password)
            server.sendmail(settings.smtp_user, to_email, msg.as_string())
        print(f"[EMAIL] Sent successfully to {to_email}")
    except Exception as e:
        print(f"[EMAIL ERROR] Failed to send to {to_email}: {e}")
        print(f"[DEV] Reset link (email failed): {reset_link}")
