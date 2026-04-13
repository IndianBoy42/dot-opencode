#!/usr/bin/env python3
"""
Extract text from PDF as LLM-optimized markdown using PyMuPDF.
Fastest option for text-based PDFs.

Usage:
    uv run extract_pymupdf.py input.pdf [output.md]
"""
# /// script
# requires-python = ">=3.10"
# dependencies = ["pymupdf4llm>=0.0.17"]
# ///

import sys
from pathlib import Path


def extract_pdf_to_markdown(pdf_path: str, pages: list[int] | None = None) -> str:
    """Extract PDF content as LLM-optimized markdown."""
    import pymupdf4llm

    kwargs = {}
    if pages is not None:
        kwargs["pages"] = pages
    return pymupdf4llm.to_markdown(pdf_path, **kwargs)


def main():
    if len(sys.argv) < 2:
        print("Usage: uv run extract_pymupdf.py <input.pdf> [output.md] [--pages=0,1,2]", file=sys.stderr)
        sys.exit(1)

    input_path = sys.argv[1]
    output_path = None
    pages = None

    for arg in sys.argv[2:]:
        if arg.startswith("--pages="):
            pages = [int(p) for p in arg.split("=")[1].split(",")]
        else:
            output_path = arg

    if not Path(input_path).exists():
        print(f"Error: File not found: {input_path}", file=sys.stderr)
        sys.exit(1)

    result = extract_pdf_to_markdown(input_path, pages=pages)

    if output_path:
        Path(output_path).write_text(result, encoding="utf-8")
        print(f"Extracted {len(result)} characters to {output_path}", file=sys.stderr)
    else:
        print(result)


if __name__ == "__main__":
    main()
