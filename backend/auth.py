from functools import wraps

from flask import current_app, g, jsonify, request
from sqlalchemy.exc import IntegrityError

from extensions import db
from models import User

try:
    import jwt
except ImportError:
    jwt = None


def _identity_from_request():
    if current_app.config["AUTH_DISABLED"]:
        return (
            request.headers.get("X-Test-User", "test-user"),
            request.headers.get("X-Test-Email", "test@example.com"),
            "Test User",
        )
    header = request.headers.get("Authorization", "")
    if not header.startswith("Bearer "):
        raise ValueError("Missing Bearer token")
    if jwt is None:
        raise RuntimeError("PyJWT is required for authentication")
    options = {"require": ["exp", "sub"]}
    kwargs = {
        "algorithms": current_app.config["JWT_ALGORITHMS"],
        "options": options,
    }
    if current_app.config.get("JWT_AUDIENCE"):
        kwargs["audience"] = current_app.config["JWT_AUDIENCE"]
    else:
        kwargs["options"]["verify_aud"] = False
    if current_app.config.get("JWT_ISSUER"):
        kwargs["issuer"] = current_app.config["JWT_ISSUER"]
    payload = jwt.decode(
        header[7:],
        current_app.config["JWT_SECRET"],
        **kwargs,
    )
    return str(payload["sub"]), payload.get("email"), payload.get("name")


def _resolve_user(user_id, email, name):
    """Map JWT identity onto a durable User row.

    Frontend memory-store restarts can mint a new UUID for the same email.
    Prefer an existing email match so documents/chats stay attached.
    """
    normalized_email = (email or "").strip().lower() or None
    user = db.session.get(User, user_id)
    if user is None and normalized_email:
        user = User.query.filter_by(email=normalized_email).first()
    if user is None:
        user = User(id=user_id, email=normalized_email, display_name=name)
        db.session.add(user)
        try:
            db.session.commit()
        except IntegrityError:
            db.session.rollback()
            if normalized_email:
                user = User.query.filter_by(email=normalized_email).first()
            if user is None:
                user = db.session.get(User, user_id)
            if user is None:
                raise
        return user

    changed = False
    if normalized_email and user.email != normalized_email:
        # Avoid colliding with another account that already owns this email.
        clash = User.query.filter(User.email == normalized_email, User.id != user.id).first()
        if clash is None:
            user.email, changed = normalized_email, True
    if name and user.display_name != name:
        user.display_name, changed = name, True
    if changed:
        db.session.commit()
    return user


def auth_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        try:
            user_id, email, name = _identity_from_request()
            g.user = _resolve_user(user_id, email, name)
        except Exception as exc:
            db.session.rollback()
            return jsonify({"error": "unauthorized", "detail": str(exc)}), 401
        return view(*args, **kwargs)

    return wrapped
