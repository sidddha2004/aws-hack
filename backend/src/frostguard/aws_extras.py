"""Amazon Polly (voice alerts) and Amazon SNS (email trip briefings)."""

from __future__ import annotations

import base64
import os
import re

EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,190}\.[A-Za-z]{2,}$")


def polly_enabled() -> bool:
    return os.environ.get("POLLY_ENABLED", "false").lower() == "true"


def synthesize(text: str, language: str = "en-IN") -> dict:
    if not polly_enabled():
        raise NotImplementedError("Polly is not enabled")
    text = text.strip()[:600]
    if not text:
        raise ValueError("text is required")
    if language not in ("en-IN", "hi-IN"):
        raise ValueError("language must be en-IN or hi-IN")
    import boto3

    resp = boto3.client("polly").synthesize_speech(
        Text=text,
        OutputFormat="mp3",
        VoiceId=os.environ.get("POLLY_VOICE", "Kajal"),
        Engine="neural",
        LanguageCode=language,
    )
    audio = resp["AudioStream"].read()
    return {"audio_base64": base64.b64encode(audio).decode("ascii"), "content_type": "audio/mpeg"}


def _topic_arn() -> str | None:
    return os.environ.get("TOPIC_ARN") or None


def subscribe_email(email: str) -> dict:
    email = (email or "").strip()
    if not EMAIL_RE.match(email):
        raise ValueError("Enter a valid email address")
    arn = _topic_arn()
    if not arn:
        raise NotImplementedError("SNS topic is not configured")
    import boto3

    boto3.client("sns").subscribe(TopicArn=arn, Protocol="email", Endpoint=email)
    return {"status": "pending_confirmation", "message": "Check your inbox and confirm the AWS SNS subscription."}


def publish_briefing(subject: str, message: str) -> bool:
    arn = _topic_arn()
    if not arn:
        return False
    import boto3

    boto3.client("sns").publish(TopicArn=arn, Subject=subject[:100], Message=message)
    return True
