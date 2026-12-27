import json
import os
from pathlib import Path
from typing import Any, Dict, Optional
from cryptography.fernet import Fernet

BASE_DIR = Path(__file__).resolve().parent
KEY_PATH = BASE_DIR / ".vault.key"
VAULT_PATH = BASE_DIR / ".vault.json"


def _get_cipher() -> Fernet:
    if not KEY_PATH.exists():
        key = Fernet.generate_key()
        KEY_PATH.write_bytes(key)
        try:
            os.chmod(KEY_PATH, 0o600)
        except OSError:
            pass
    else:
        key = KEY_PATH.read_bytes().strip()
    return Fernet(key)


def mask_secret(value: Optional[str]) -> str:
    if not value:
        return ""
    s = str(value).strip()
    if len(s) <= 4:
        return "*" * len(s)
    return ("*" * max(4, len(s) - 4)) + s[-4:]


def save_credentials(payload: Dict[str, Any]) -> Dict[str, Any]:
    cipher = _get_cipher()
    raw = json.dumps(payload).encode("utf-8")
    token = cipher.encrypt(raw)
    VAULT_PATH.write_bytes(token)
    try:
        os.chmod(VAULT_PATH, 0o600)
    except OSError:
        pass
    return get_masked_credentials()


def load_credentials() -> Dict[str, Any]:
    if not VAULT_PATH.exists():
        return {"broker": "SANDBOX"}
    try:
        cipher = _get_cipher()
        decrypted = cipher.decrypt(VAULT_PATH.read_bytes())
        data = json.loads(decrypted.decode("utf-8"))
        if isinstance(data, dict):
            return data
    except Exception:
        pass
    return {"broker": "SANDBOX"}


def get_masked_credentials() -> Dict[str, Any]:
    creds = load_credentials()
    broker = creds.get("broker", "SANDBOX")
    return {
        "broker": broker,
        "client_id_masked": mask_secret(creds.get("client_id")),
        "api_key_masked": mask_secret(creds.get("api_key")),
        "has_api_secret": bool(creds.get("api_secret")),
        "has_access_token": bool(creds.get("access_token")),
        "static_ip_note": creds.get("static_ip_note", ""),
        "saved": VAULT_PATH.exists(),
    }


def clear_credentials() -> None:
    if VAULT_PATH.exists():
        VAULT_PATH.unlink()
