from typing import Protocol


class Mailer(Protocol):
    """Sends one email with attachments (RFC 0005, step 8). The addresses are used for this send only."""

    def send(self, to: list[str], subject: str, text: str, attachments: list[tuple[str, bytes]]) -> None:
        """Raises when the email did not go."""
        ...
