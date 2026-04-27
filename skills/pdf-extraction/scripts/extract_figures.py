#!/usr/bin/env python3
"""
Extract all embedded images/figures from a PDF to a subdirectory as PNG files.

Run this FIRST when a PDF contains figures or images you need to OCR or analyse.
Saving the raw PNGs creates a ground-truth reference so you can verify any
subsequent extraction or OCR results against the original visuals.

Output layout:
    <output_dir>/
        page{N:04d}_img{M:03d}.png   — embedded raster images
        page{N:04d}_fig{M:03d}.png   — vector drawings / figure regions (rendered)

Usage:
    uv run extract_figures.py input.pdf [output_dir]

    output_dir defaults to "<pdf_stem>_figures/" next to the input file.
"""
# /// script
# requires-python = ">=3.10"
# dependencies = ["pymupdf>=1.23"]
# ///

import sys
from pathlib import Path


def extract_figures(pdf_path: str, output_dir: str | None = None) -> list[Path]:
    """
    Extract every image and rendered figure region from *pdf_path* to *output_dir*.

    Returns the list of written PNG paths so callers can iterate over them.
    """
    import fitz  # PyMuPDF

    pdf_file = Path(pdf_path).resolve()
    if not pdf_file.exists():
        raise FileNotFoundError(pdf_file)

    out_dir = Path(output_dir) if output_dir else pdf_file.parent / f"{pdf_file.stem}_figures"
    out_dir.mkdir(parents=True, exist_ok=True)

    doc = fitz.open(str(pdf_file))
    written: list[Path] = []

    for page_num, page in enumerate(doc, start=1):
        # ── 1. Embedded raster images ─────────────────────────────────────────
        image_list = page.get_images(full=True)
        for img_idx, img_info in enumerate(image_list, start=1):
            xref = img_info[0]
            try:
                base_image = doc.extract_image(xref)
            except Exception:
                continue

            img_bytes = base_image["image"]
            ext = base_image.get("ext", "png").lower()

            # Always save as PNG for consistency; convert if the source is not PNG
            if ext == "png":
                raw_bytes = img_bytes
            else:
                # Render via a temporary fitz pixmap for uniform PNG output
                pix = fitz.Pixmap(img_bytes)
                if pix.colorspace and pix.colorspace.n > 3:
                    pix = fitz.Pixmap(fitz.csRGB, pix)
                raw_bytes = pix.tobytes("png")

            dest = out_dir / f"page{page_num:04d}_img{img_idx:03d}.png"
            dest.write_bytes(raw_bytes)
            written.append(dest)

        # ── 2. Vector / mixed figure regions (via page rendering) ────────────
        # Detect drawing-heavy regions using PyMuPDF's path/drawing info.
        # Each contiguous cluster of paths that doesn't overlap an extracted
        # raster image is rendered as a cropped page snapshot.
        drawings = page.get_drawings()
        if not drawings:
            continue

        # Build bounding boxes for clusters of vector drawings
        clusters: list[fitz.Rect] = []
        for d in drawings:
            r = fitz.Rect(d["rect"])
            merged = False
            for i, c in enumerate(clusters):
                if not (r & c).is_empty:  # overlapping — merge
                    clusters[i] = c | r
                    merged = True
                    break
            if not merged:
                clusters.append(r)

        # Skip clusters that are tiny (noise) or cover the full page
        page_area = page.rect.width * page.rect.height
        for fig_idx, cluster in enumerate(clusters, start=1):
            area = cluster.width * cluster.height
            if area < 400 or area > 0.9 * page_area:  # too small or full-page bg
                continue

            # Skip if this region is fully covered by an already-saved raster image
            already_extracted = False
            for img_info in image_list:
                img_rects = page.get_image_rects(img_info[0])
                for ir in img_rects:
                    if (cluster & ir).get_area() > 0.8 * area:
                        already_extracted = True
                        break
                if already_extracted:
                    break
            if already_extracted:
                continue

            # Render the cluster region at 2× scale for legibility
            mat = fitz.Matrix(2, 2)
            clip = cluster + fitz.Rect(-4, -4, 4, 4)  # small padding
            clip &= page.rect                           # clamp to page bounds
            pix = page.get_pixmap(matrix=mat, clip=clip, alpha=False)

            dest = out_dir / f"page{page_num:04d}_fig{fig_idx:03d}.png"
            pix.save(str(dest))
            written.append(dest)

    doc.close()
    return written


def main():
    if len(sys.argv) < 2:
        print(
            "Usage: uv run extract_figures.py <input.pdf> [output_dir]",
            file=sys.stderr,
        )
        sys.exit(1)

    pdf_path = sys.argv[1]
    output_dir = sys.argv[2] if len(sys.argv) > 2 else None

    try:
        paths = extract_figures(pdf_path, output_dir)
    except FileNotFoundError as e:
        print(f"Error: {e}", file=sys.stderr)
        sys.exit(1)

    if not paths:
        print("No images or figures found.", file=sys.stderr)
        sys.exit(0)

    out_dir = paths[0].parent
    print(f"Saved {len(paths)} figure(s) to {out_dir}/", file=sys.stderr)
    for p in paths:
        print(p)


if __name__ == "__main__":
    main()
