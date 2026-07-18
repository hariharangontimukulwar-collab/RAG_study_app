try:
    from flask_sqlalchemy import SQLAlchemy
except ImportError as exc:  # pragma: no cover - produces a useful startup error
    raise RuntimeError("Install backend requirements (Flask-SQLAlchemy is required)") from exc

db = SQLAlchemy()

