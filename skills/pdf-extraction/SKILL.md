---
name: pdf-extraction
description: >-
  Extract text, tables, and structured data from PDFs. Use when processing
  datasheets, academic papers, technical documents, or any PDF for information
  extraction, search, or software implementation. Supports text-based and
  scanned/image PDFs with OCR.
---

# PDF Extraction

Extract text, tables, metadata, and structured information from PDF documents for software implementation, analysis, or LLM consumption.

## When to Use

- Processing electronics/component datasheets (pin tables, electrical characteristics, timing diagrams)
- Extracting equations, algorithms, or parameters from academic papers
- Pulling tables, specifications, or structured data from technical PDFs
- Converting PDFs to markdown for LLM context or RAG pipelines
- Searching within PDF content for specific sections or values

## Tool Selection

Pick the right tool for the job:

| Scenario | Tool | Why |
|----------|------|-----|
| **Fast text extraction** | `pymupdf4llm` | Fastest, LLM-optimized markdown |
| **Tables / datasheets** | `pdfplumber` | Best table detection and extraction |
| **Scanned PDFs (with API)** | Mistral OCR | Best accuracy on scans, math, complex layouts |
| **Scanned PDFs (local)** | `pytesseract` + `pdf2image` | Free, offline, requires system deps |
| **Academic papers** | `pymupdf4llm` or `marker-pdf` | Good structure preservation, multi-column |
| **RAG / chunking** | `pymupdf4llm` with `page_chunks=True` | Returns chunks with metadata |

### Decision Flow

1. Is it scanned / image-based? → OCR path (Mistral OCR or pytesseract)
2. Need tables? → pdfplumber
3. Need speed or markdown? → pymupdf4llm
4. Complex academic layout? → marker-pdf or MinerU

## Scripts

All scripts are standalone, uv-runnable with inline dependencies (PEP 723). No pre-install needed.

```bash
# Fast markdown extraction (best default)
uv run scripts/extract_pymupdf.py input.pdf output.md

# Table-focused extraction (datasheets, specs)
uv run scripts/extract_pdfplumber.py input.pdf output.md

# Scanned PDF via Mistral OCR API
MISTRAL_API_KEY="..." uv run scripts/extract_mistral_ocr.py input.pdf output.md

# Scanned PDF via local Tesseract OCR
uv run scripts/extract_with_ocr.py input.pdf output.txt
```

Scripts are in the `scripts/` directory relative to this skill. Use absolute paths:
`uv run ~/.config/opencode/skills/pdf-extraction/scripts/extract_pymupdf.py input.pdf`

## Inline Extraction Patterns

When scripts aren't needed, use these patterns directly in code.

### Quick Text to Markdown

```python
import pymupdf4llm

# Full document
md = pymupdf4llm.to_markdown("datasheet.pdf")

# Specific pages
md = pymupdf4llm.to_markdown("paper.pdf", pages=[0, 1, 2])

# RAG chunks with metadata
chunks = pymupdf4llm.to_markdown("paper.pdf", page_chunks=True)
for chunk in chunks:
    print(f"Page {chunk['metadata']['page']}: {chunk['text'][:200]}...")
```

### Table Extraction (Datasheets)

```python
import pdfplumber

with pdfplumber.open("datasheet.pdf") as pdf:
    for page in pdf.pages:
        tables = page.extract_tables()
        for table in tables:
            # table[0] is header row, table[1:] is data
            for row in table:
                print(row)
```

#### Electrical Characteristics Table

```python
import pdfplumber
import pandas as pd

def extract_specs_table(pdf_path, page_num=None):
    """Extract specification tables from component datasheets."""
    dfs = []
    with pdfplumber.open(pdf_path) as pdf:
        pages = [pdf.pages[page_num]] if page_num is not None else pdf.pages
        for page in pages:
            tables = page.extract_tables({
                "vertical_strategy": "lines",
                "horizontal_strategy": "lines",
                "snap_tolerance": 5,
            })
            for table in tables:
                if table and len(table) > 1:
                    df = pd.DataFrame(table[1:], columns=table[0])
                    dfs.append(df)
    return dfs
```

#### Advanced Table Settings

For PDFs with inconsistent table borders (common in datasheets):

```python
table_settings = {
    "vertical_strategy": "text",       # "lines", "text", or "explicit"
    "horizontal_strategy": "text",
    "snap_tolerance": 3,
    "join_tolerance": 3,
    "min_words_vertical": 3,
    "min_words_horizontal": 1,
    "intersection_tolerance": 3,
}
tables = page.extract_tables(table_settings)
```

### Search Within PDF

```python
import pdfplumber

def search_pdf(pdf_path, query, case_insensitive=True):
    """Find pages and positions containing query text."""
    results = []
    with pdfplumber.open(pdf_path) as pdf:
        for i, page in enumerate(pdf.pages):
            text = page.extract_text() or ""
            if case_insensitive:
                if query.lower() in text.lower():
                    results.append({"page": i + 1, "text": text})
            else:
                if query in text:
                    results.append({"page": i + 1, "text": text})
    return results
```

### Extract by Region (Crop)

Useful when you know where data lives on the page (e.g., header block of a datasheet):

```python
with pdfplumber.open("datasheet.pdf") as pdf:
    page = pdf.pages[0]
    # bbox = (x0, top, x1, bottom) in points
    header = page.crop((0, 0, page.width, 150))
    print(header.extract_text())
```

### Extract by Font (Headings, Bold)

```python
def extract_headings(page, min_size=14):
    """Extract text in larger fonts (likely headings)."""
    chars = page.chars
    heading_chars = [c for c in chars if c['size'] >= min_size]
    # Group consecutive chars
    if not heading_chars:
        return []
    lines, current = [], heading_chars[0]['text']
    for prev, c in zip(heading_chars, heading_chars[1:]):
        if abs(c['top'] - prev['top']) < 2:
            current += c['text']
        else:
            lines.append(current.strip())
            current = c['text']
    lines.append(current.strip())
    return [l for l in lines if l]
```

### Metadata

```python
import pdfplumber

with pdfplumber.open("document.pdf") as pdf:
    meta = pdf.metadata
    print(f"Title: {meta.get('Title')}")
    print(f"Author: {meta.get('Author')}")
    print(f"Pages: {len(pdf.pages)}")
```

## OCR for Scanned Documents

### Mistral OCR API (Recommended)

Best accuracy on complex layouts, math equations (94%), and scanned documents (98%+). ~$1/1000 pages.

```python
from mistralai import Mistral
import base64

client = Mistral(api_key="your-key")

# From URL
response = client.ocr.process(
    model="mistral-ocr-latest",
    document={"type": "document_url", "document_url": "https://example.com/doc.pdf"}
)

# From local file
with open("scanned.pdf", "rb") as f:
    b64 = base64.standard_b64encode(f.read()).decode()
response = client.ocr.process(
    model="mistral-ocr-latest",
    document={"type": "base64", "base64": b64}
)

for page in response.pages:
    print(page.markdown)
```

### Local OCR (Tesseract)

Free, offline. Requires: `apt install tesseract-ocr poppler-utils` (or `brew install tesseract poppler`).

```python
import pytesseract
from pdf2image import convert_from_path

images = convert_from_path("scanned.pdf", dpi=300)
for i, img in enumerate(images):
    text = pytesseract.image_to_string(img, lang="eng")
    print(f"Page {i+1}: {text[:200]}...")
```

## References

- [references/local-tools.md](references/local-tools.md) — detailed comparison of all local extraction libraries
- [references/api-services.md](references/api-services.md) — API-based OCR services comparison and usage

## Tips for Datasheets

- Pin tables often use `"lines"` strategy (bordered tables)
- Electrical specs may span multiple pages — extract all, then filter by column headers
- Use `page.to_image().debug_tablefinder()` to visualize what pdfplumber detects
- If tables are missed, try `"text"` strategy instead of `"lines"`
- Part numbers / ordering info are usually in the first or last pages

## Tips for Academic Papers

- Multi-column layouts: `pymupdf4llm` handles these well out of the box
- Equations: Mistral OCR has 94% accuracy on LaTeX math extraction
- References sections: extract text, then parse with regex for citation data
- For heavy math papers, consider `marker-pdf` or MinerU which specialize in academic layout
