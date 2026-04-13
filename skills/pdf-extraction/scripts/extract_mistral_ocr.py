#!/usr/bin/env python3
"""
Extract text from PDF using Mistral OCR API.
Best for scanned documents, complex layouts, and math equations.

Usage:
    MISTRAL_API_KEY="..." uv run extract_mistral_ocr.py input.pdf [output.md]
    MISTRAL_API_KEY="..." uv run extract_mistral_ocr.py https://example.com/doc.pdf [output.md]
"""
# /// script
# requires-python = ">=3.10"
# dependencies = ["mistralai>=1.0.0"]
# ///

import os
import sys
import base64
from pathlib import Path


def extract_with_mistral_ocr(source: str) -> str:
    """
    Extract PDF content using Mistral OCR API.

    Args:
        source: Local file path or URL to PDF

    Returns:
        Extracted text in markdown format
    """
    from mistralai import Mistral

    api_key = os.environ.get("MISTRAL_API_KEY")
    if not api_key:
        raise ValueError("MISTRAL_API_KEY environment variable not set")

    client = Mistral(api_key=api_key)

    if source.startswith("http://") or source.startswith("https://"):
        ocr_response = client.ocr.process(
            model="mistral-ocr-latest",
            document={
                "type": "document_url",
                "document_url": source,
            },
        )
    else:
        file_path = Path(source)
        if not file_path.exists():
            raise FileNotFoundError(f"File not found: {source}")

        with open(file_path, "rb") as f:
            file_content = base64.standard_b64encode(f.read()).decode("utf-8")

        ocr_response = client.ocr.process(
            model="mistral-ocr-latest",
            document={
                "type": "base64",
                "base64": file_content,
            },
        )

    output_parts = []
    for page in ocr_response.pages:
        output_parts.append(page.markdown)

    return "\n\n---\n\n".join(output_parts)


def main():
    if len(sys.argv) < 2:
        print(
            "Usage: MISTRAL_API_KEY=... uv run extract_mistral_ocr.py <input.pdf|url> [output.md]",
            file=sys.stderr,
        )
        sys.exit(1)

    source = sys.argv[1]
    output_path = sys.argv[2] if len(sys.argv) > 2 else None

    try:
        result = extract_with_mistral_ocr(source)
    except (ValueError, FileNotFoundError) as e:
        print(f"Error: {e}", file=sys.stderr)
        sys.exit(1)

    if output_path:
        Path(output_path).write_text(result, encoding="utf-8")
        print(f"Extracted {len(result)} characters to {output_path}", file=sys.stderr)
    else:
        print(result)


if __name__ == "__main__":
    main()
