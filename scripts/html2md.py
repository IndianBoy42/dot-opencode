#!/usr/bin/env python3
"""html2md.py — Pipeline to extract & clean HTML pages into Markdown.

Designed for web-archive / Next.js docs pages (like Claude API Docs),
but generalizable to similar HTML saved-from-browser pages.

Usage:
    python3 html2md.py <input.html> [-o output.md] [--raw] [--keep-links]

Steps:
    1. Parse HTML with BeautifulSoup + lxml
    2. Strip Wayback Machine / archive.org artifacts
    3. Remove nav, header, footer, sidebar, scripts, styles, SVGs
    4. Extract main content area
    5. Flatten heading wrappers, callouts, code blocks, accordions
    6. Convert cleaned HTML → Markdown via pandoc (fallback: internal converter)
    7. Post-process: clean URLs, fix formatting artifacts
"""

import argparse
import re
import subprocess
import sys
from pathlib import Path

from bs4 import BeautifulSoup, NavigableString, Tag

# ── Step 1: Parse ──────────────────────────────────────────────────────────

def parse_html(html_path: Path) -> BeautifulSoup:
    html = html_path.read_text(encoding="utf-8", errors="replace")
    soup = BeautifulSoup(html, "lxml")
    return soup

# ── Step 2: Remove Wayback / archive.org noise ─────────────────────────────

def remove_wayback_artifacts(soup: BeautifulSoup) -> None:
    """Remove Wayback Machine banner, scripts, and injected elements."""
    # Remove WM banner div
    for div in soup.find_all(id="wm-ipp-base"):
        div.decompose()
    for div in soup.find_all(id="wm-ipp"):
        div.decompose()
    # Remove WM scripts
    for tag in soup.find_all("script", src=True):
        src = tag.get("src", "")
        if any(x in src for x in ["bundle-playback", "wombat.js", "athena.js", "ruffle.js", "lupk8zyo", "f12a4347e1080fb88155"]):
            tag.decompose()
    # Remove WM inline scripts (wombat init, archive_analytics, RufflePlayer)
    for script in soup.find_all("script"):
        if not script.get("src") and script.string:
            txt = script.string
            if any(kw in txt for kw in ["__wm", "archive_analytics", "RufflePlayer", "WB_pmw", "wombat", "_sift"]):
                script.decompose()
            elif "requestAnimationFrame" in txt and "$RT" in txt:
                script.decompose()
            elif "$RC" in txt and "$RB" in txt:
                script.decompose()
            elif "__next_f" in txt:
                script.decompose()
    # Remove WM CSS links
    for link in soup.find_all("link", rel="stylesheet"):
        href = link.get("href", "")
        if any(x in href for x in ["banner-styles", "iconochive"]):
            link.decompose()
    # Remove WM style blocks that target #wm-ipp
    for style in soup.find_all("style"):
        if style.string and "#wm-ipp" in (style.string or ""):
            style.decompose()

# ── Step 3: Strip chrome elements ───────────────────────────────────────────

def remove_chrome(soup: BeautifulSoup) -> None:
    """Remove navigation, header, footer, sidebar, scripts, styles, etc."""
    # Remove all <script> tags
    for tag in soup.find_all("script"):
        tag.decompose()
    # Remove all <style> tags
    for tag in soup.find_all("style"):
        tag.decompose()
    # Remove all <link> tags
    for tag in soup.find_all("link"):
        tag.decompose()
    # Remove all <svg> tags temporarily (we'll handle specific ones later)
    # Actually, we should keep SVGs that are content, remove icon SVGs
    # Remove all SVGs since these pages use them for icons/buttons only
    for tag in soup.find_all("svg"):
        tag.decompose()
    # Remove header, nav, footer
    for tag in soup.find_all(["header", "nav", "footer"]):
        tag.decompose()
    # Remove Inkeep search widget
    for div in soup.find_all(id="inkeep-widget-root"):
        div.decompose()
    for div in soup.find_all(attrs={"data-theme": True}):
        if div.get("id", "").startswith("inkeep") or "inkeep" in " ".join(div.get("class", [])):
            div.decompose()
    # Remove <next-route-announcer>
    for tag in soup.find_all("next-route-announcer"):
        tag.decompose()
    # Remove all <button> tags (copy buttons, link buttons, accordion toggles etc.)
    for tag in soup.find_all("button"):
        tag.decompose()
    # Remove <aside> (sidebar)
    for tag in soup.find_all("aside"):
        tag.decompose()

# ── Step 4: Extract main content ────────────────────────────────────────────

def extract_main_content(soup: BeautifulSoup) -> Tag:
    """Find and return the main content container."""
    # Try specific selectors in order of preference
    for selector in [
        ("article", None),
        ("main", None),
        ("div", {"data-docs-layout": "true"}),
        ("div", {"class": "prose"}),
    ]:
        tag_name, attrs = selector
        found = soup.find(tag_name, attrs=attrs) if attrs else soup.find(tag_name)
        if found:
            return found

    # Fallback: find the div that has the article content by looking for
    # the container with h1/h2 and substantial text
    for div in soup.find_all("div"):
        if div.find(["h1", "h2"]) and len(div.get_text(strip=True)) > 500:
            return div

    # Last resort: body
    return soup.find("body") or soup

# ── Step 5: Flatten/transform content elements ──────────────────────────────

def flatten_headings(content: Tag) -> None:
    """Unwrap heading div wrappers: <h2><div id=...><div>text</div></div></h2> → <h2 id=...>text</h2>"""
    for level in ["h1", "h2", "h3", "h4", "h5", "h6"]:
        for heading in content.find_all(level):
            # The heading often contains a <div> with the id and the text
            inner_div = heading.find("div", id=True)
            if inner_div:
                # Transfer id to heading
                heading["id"] = inner_div["id"]
                # Replace heading contents with just the text
                heading.clear()
                heading.append(NavigableString(inner_div.get_text()))
            else:
                # Just unwrap inner divs
                for div in heading.find_all("div"):
                    div.unwrap()

def flatten_callouts(content: Tag) -> None:
    """Convert callout boxes to blockquote elements that preserve links and inline formatting.

    Two types:
    - Lightbulb icon → 💡
    - Accent (blue) → ⚠️
    """
    soup = _get_soup(content)

    for callout in content.find_all("div", class_="callout"):
        # Detect type
        callout_classes = " ".join(callout.get("class", []))
        is_accent = "accent" in callout_classes
        prefix = "⚠️" if is_accent else "💡"

        # Get the content div
        text_div = callout.find("div", class_="grow")

        # Create a blockquote
        blockquote = soup.new_tag("blockquote")

        if text_div:
            # Check for title (strong/b element before main content)
            title_elem = text_div.find("strong") or text_div.find("b")
            title = ""
            if title_elem and title_elem.get_text().strip():
                title = title_elem.get_text().strip()
                # Remove title from text_div to avoid duplication
                title_elem.decompose()

            # Get remaining content as HTML string and clean it up
            content_html = str(text_div)
            # Remove the outer div wrapper
            content_html = re.sub(r'^<div[^>]*>', '', content_html)
            content_html = re.sub(r'</div>$', '', content_html)

            # Create single paragraph with prefix
            p = soup.new_tag("p")

            # Build the content
            parts = []
            if title:
                parts.append(f"**{title}**")
            parts.append(f"**{prefix}**")

            # Get text content but preserve inline code
            # Use get_text() but handle inline code specially
            for elem in text_div.children:
                if isinstance(elem, NavigableString):
                    text = str(elem).strip()
                    if text:
                        parts.append(text)
                elif elem.name in ("code",):
                    # Inline code
                    code_text = elem.get_text()
                    parts.append(f"`{code_text}`")
                elif elem.name == "p":
                    # Paragraph content - extract text with inline code
                    for child in elem.children:
                        if isinstance(child, NavigableString):
                            parts.append(str(child))
                        elif child.name == "code":
                            parts.append(f"`{child.get_text()}`")
                        elif child.name in ("strong", "b"):
                            parts.append(f"**{child.get_text()}**")
                        elif child.name in ("em", "i"):
                            parts.append(f"*{child.get_text()}*")
                        elif child.name == "a":
                            href = child.get("href", "")
                            text = child.get_text()
                            parts.append(f"[{text}]({href})")
                        else:
                            parts.append(child.get_text())
                elif elem.name in ("strong", "b"):
                    parts.append(f"**{elem.get_text()}**")
                elif elem.name in ("em", "i"):
                    parts.append(f"*{elem.get_text()}*")
                elif elem.name == "a":
                    href = elem.get("href", "")
                    text = elem.get_text()
                    parts.append(f"[{text}]({href})")

            # Join and clean up
            text_content = " ".join(parts)
            text_content = re.sub(r'\s+', ' ', text_content).strip()
            p.string = text_content
            blockquote.append(p)
        else:
            p = soup.new_tag("p")
            p.string = f"**{prefix}** {callout.get_text(strip=True)}"
            blockquote.append(p)

        callout.replace_with(blockquote)

def _get_soup(tag: Tag) -> BeautifulSoup:
    """Walk up to the root BeautifulSoup object."""
    node = tag
    while node.parent is not None:
        node = node.parent
        if isinstance(node, BeautifulSoup):
            return node
    return None

def flatten_code_blocks(content: Tag) -> None:
    """Clean up code blocks: remove shiki spans, extract language hints, remove copy buttons."""
    soup = _get_soup(content)
    for code_container in content.find_all("div", class_="group"):
        if not code_container.find("pre"):
            continue

        pre = code_container.find("pre")

        # Try to get language from code tag class or shiki pre tag
        code_tag = pre.find("code")
        lang = ""
        # Check <code> class first
        if code_tag:
            classes = code_tag.get("class", [])
            for cls in classes:
                if cls.startswith("language-"):
                    lang = cls.replace("language-", "")
                    break
        # Check shiki pre tag class for language (e.g., "shiki python" but not "shiki-themes")
        if not lang and pre:
            pre_classes = pre.get("class", [])
            for cls in pre_classes:
                if cls in ("shiki", "shiki-themes", "inline-block", "min-w-full", "pr-4"):
                    continue
                if cls.startswith("--") or cls.startswith("github-") or cls == "dark-plus":
                    continue
                # Remaining class might be the language
                if not cls.startswith("shiki-"):
                    lang = cls
                    break
        # Try to detect Python heuristically if still no language
        if not lang and code_tag:
            code_text = code_tag.get_text()
            if "import anthropic" in code_text or "client.messages.create" in code_text:
                lang = "python"

        # Get code text - strip shiki spans to get plain text
        if code_tag:
            # Flatten spans to just their text content
            code_text = code_tag.get_text()
        else:
            code_text = pre.get_text()

        # Check for label/title div above the pre
        title_div = code_container.find("div", class_="text-xs")
        title = ""
        if title_div:
            title = title_div.get_text(strip=True)

        # Build replacement using soup
        if lang:
            new_pre = soup.new_tag("pre")
            new_code = soup.new_tag("code", attrs={"class": f"language-{lang}"})
            new_code.string = code_text
            new_pre.append(new_code)
        else:
            new_pre = soup.new_tag("pre")
            new_pre.string = code_text

        if title:
            title_p = soup.new_tag("p")
            title_p.string = f"**{title}**"
            code_container.replace_with(title_p, new_pre)
        else:
            code_container.replace_with(new_pre)

def flatten_accordions(content: Tag) -> None:
    """Convert accordion sections to details/summary elements.

    Since accordions are collapsed (data-state="closed") with hidden content,
    we extract just the title since we can't get the content.
    """
    soup = _get_soup(content)
    for accordion in content.find_all("div", attrs={"data-orientation": "vertical"}):
        # Find the title button
        title_tag = accordion.find("span", class_="font-semibold")
        if title_tag:
            title = title_tag.get_text(strip=True)
            # Create a simple collapsible marker
            details = soup.new_tag("p")
            em = soup.new_tag("em")
            em.string = f"*{title} (see full docs for details)*"
            details.append(em)
            accordion.replace_with(details)
        else:
            accordion.decompose()

def clean_inline_code(content: Tag) -> None:
    """Strip CSS classes from inline <code> tags, keep content."""
    for code in content.find_all("code"):
        # Remove all attributes except optionally class for language detection
        is_inline = not code.parent or code.parent.name != "pre"
        if is_inline:
            # Keep the text, strip the classes
            for attr in list(code.attrs.keys()):
                del code.attrs[attr]
            # Preserve any HTML entities
            text = code.get_text()
            code.clear()
            code.append(NavigableString(text))

def clean_links(content: Tag) -> None:
    """Clean archive.org URLs back to original URLs."""
    for a in content.find_all("a", href=True):
        href = a["href"]
        # Remove Wayback Machine prefix
        # Pattern: https://web.archive.org/web/20260403051050mp_/https://platform.claude.com/...
        # or: https://web.archive.org/web/20260403051050/https://platform.claude.com/...
        wb_match = re.match(
            r"https?://web\.archive\.org/web/\d+(mp_)?/(https?://.*)",
            href,
        )
        if wb_match:
            a["href"] = wb_match.group(2)

        # Ensure links have spaces around them when adjacent to text
        # Pandoc may merge link text with surrounding text
        prev = a.previous_sibling
        if prev and isinstance(prev, NavigableString):
            if not str(prev).endswith(" "):
                prev.replace_with(NavigableString(str(prev) + " "))

def clean_empty_tags(content: Tag) -> None:
    """Remove empty tags left after cleanup."""
    for tag in content.find_all(True):
        if tag.name not in ["br", "hr", "img", "pre", "code"] and not tag.get_text(strip=True) and not tag.find("pre") and not tag.find("code"):
            tag.decompose()

def remove_style_and_class_attrs(content: Tag) -> None:
    """Remove style and class attributes from all remaining tags."""
    for tag in content.find_all(True):
        if "style" in tag.attrs:
            del tag.attrs["style"]
        if "class" in tag.attrs:
            # Preserve language-* classes on code/pre tags for Pandoc
            classes = tag.get("class", [])
            has_lang = any(c.startswith("language-") for c in classes)
            if has_lang and tag.name in ("code", "pre"):
                tag.attrs["class"] = [c for c in classes if c.startswith("language-")]
            else:
                del tag.attrs["class"]
        # Clean up other noisy attributes
        for attr in list(tag.attrs.keys()):
            if attr.startswith("data-") and attr != "data-state":
                del tag.attrs[attr]
            elif attr in ["tabindex", "aria-label", "aria-hidden", "aria-expanded",
                          "aria-haspopup", "data-state", "nonce", "id"]:
                # Remove most but keep id on headings
                if attr == "id" and tag.name in ["h1", "h2", "h3", "h4", "h5", "h6"]:
                    continue
                del tag.attrs[attr]

def unwrap_styled_divs(content: Tag) -> None:
    """Unwrap divs that are just wrappers without semantic meaning."""
    # Multiple passes to handle nested divs
    for _ in range(5):
        for div in content.find_all("div"):
            # Keep divs that have specific semantic meaning
            if div.get("id") and div.name in ["h1", "h2", "h3", "h4", "h5", "h6"]:
                continue
            # Unwrap generic divs that don't contain block-level elements
            # that we want to keep as divs
            has_pre = div.find("pre") is not None
            has_blockquote = div.find("blockquote") is not None
            if not has_pre and not has_blockquote:
                div.unwrap()

# ── Step 6: Convert to Markdown ─────────────────────────────────────────────

def html_to_markdown_pandoc(html: str, keep_links: bool = True) -> str:
    """Use pandoc to convert HTML to Markdown."""
    cmd = [
        "pandoc",
        "-f", "html",
        "-t", "markdown",
        "--wrap=none",
        "--markdown-headings=atx",
        "--no-highlight",
    ]
    if keep_links:
        pass  # Default: links are preserved
    else:
        cmd.extend(["--strip-links"])

    result = subprocess.run(cmd, input=html, capture_output=True, text=True)
    if result.returncode != 0:
        print(f"Pandoc error: {result.stderr}", file=sys.stderr)
        return html  # Fallback: return cleaned HTML
    return result.stdout

def html_to_markdown_custom(content: Tag) -> str:
    """Fallback custom HTML→MD converter using BeautifulSoup traversal."""
    lines = []
    _render(content, lines)
    return "\n".join(lines)

def _render(tag, lines: list) -> None:
    """Recursive renderer."""
    if isinstance(tag, NavigableString):
        text = str(tag)
        # Collapse whitespace
        text = re.sub(r'\s+', ' ', text)
        if text.strip():
            lines.append(text)
        return

    if not isinstance(tag, Tag):
        return

    name = tag.name

    if name in ["h1", "h2", "h3", "h4", "h5", "h6"]:
        level = int(name[1])
        text = tag.get_text(strip=True)
        heading_id = tag.get("id", "")
        lines.append("")
        heading = f"{'#' * level} {text}"
        if heading_id:
            heading += f" {{#{heading_id}}}"
        lines.append(heading)
        lines.append("")
        return

    if name == "p":
        text = _inline_render(tag)
        if text.strip():
            lines.append("")
            lines.append(text.strip())
            lines.append("")
        return

    if name == "pre":
        code_tag = tag.find("code")
        lang = ""
        if code_tag:
            for cls in code_tag.get("class", []):
                if cls.startswith("language-"):
                    lang = cls.replace("language-", "")
            code_text = code_tag.get_text() if code_tag else tag.get_text()
        else:
            code_text = tag.get_text()
        lines.append("")
        lines.append(f"```{lang}")
        lines.append(code_text.rstrip())
        lines.append("```")
        lines.append("")
        return

    if name in ["ul", "ol"]:
        lines.append("")
        for i, li in enumerate(tag.find_all("li", recursive=False)):
            prefix = f"{i+1}." if name == "ol" else "-"
            text = _inline_render(li)
            lines.append(f"{prefix} {text}")
        lines.append("")
        return

    if name == "blockquote":
        text = _inline_render(tag)
        for line in text.split("\n"):
            lines.append(f"> {line}")
        lines.append("")
        return

    if name == "a":
        text = tag.get_text(strip=True)
        href = tag.get("href", "")
        if href and text:
            lines.append(f"[{text}]({href})")
        elif text:
            lines.append(text)
        return

    if name == "strong" or name == "b":
        text = tag.get_text(strip=True)
        lines.append(f"**{text}**")
        return

    if name == "em" or name == "i":
        text = tag.get_text(strip=True)
        lines.append(f"*{text}*")
        return

    if name == "code":
        text = tag.get_text()
        lines.append(f"`{text}`")
        return

    # Default: render children
    for child in tag.children:
        _render(child, lines)

def _inline_render(tag) -> str:
    """Render a tag's inline content as a string."""
    parts = []
    for child in tag.children:
        if isinstance(child, NavigableString):
            parts.append(str(child))
        elif child.name == "strong" or child.name == "b":
            parts.append(f"**{child.get_text(strip=True)}**")
        elif child.name == "em" or child.name == "i":
            parts.append(f"*{child.get_text(strip=True)}*")
        elif child.name == "code":
            parts.append(f"`{child.get_text()}`")
        elif child.name == "a":
            text = child.get_text(strip=True)
            href = child.get("href", "")
            if href:
                parts.append(f"[{text}]({href})")
            else:
                parts.append(text)
        elif child.name == "br":
            parts.append("\n")
        else:
            parts.append(child.get_text())
    return "".join(parts).strip()

# ── Step 7: Post-processing ─────────────────────────────────────────────────

def postprocess_markdown(md: str) -> str:
    """Clean up the Markdown output with targeted regex replacements."""
    # Remove excessive blank lines (3+ → 2)
    md = re.sub(r'\n{3,}', '\n\n', md)

    # Fix Wayback Machine URLs that survived
    md = re.sub(
        r'https?://web\.archive\.org/web/\d+(mp_)?/(https?://[^)\s]+)',
        r'\2',
        md,
    )

    # Remove leftover HTML entities
    md = md.replace('&amp;', '&')
    md = md.replace('&lt;', '<')
    md = md.replace('&gt;', '>')
    md = md.replace('&nbsp;', ' ')
    md = md.replace('&#39;', "'")
    md = md.replace('&#x27;', "'")
    md = md.replace('&quot;', '"')

    # Fix escaped double quotes outside code blocks (Pandoc over-escaping)
    # Don't unescape inside code fences
    lines = md.split('\n')
    result = []
    in_code = False
    for line in lines:
        if line.startswith('```'):
            in_code = not in_code
            result.append(line)
            continue
        if not in_code:
            line = line.replace('\\"', '"')
        result.append(line)
    md = '\n'.join(result)

    # Remove pandoc over-escaping of common markdown characters
    # \* → * (but not inside code blocks)
    # \[ → [ (but not inside code blocks)
    # \] → ]
    # \( → ( 
    # \) → )
    # \> → > (at start of line for blockquotes, already >)
    # \' → ' (smart quote escaping)
    md = re.sub(r'(?<!```)\\(?=[\*\[\]\(\)])', '', md)
    # Fix escaped angle brackets outside code
    md = md.replace('\\<', '<')
    md = md.replace('\\>', '>')
    # Fix escaped single quotes (pandoc smart escaping)
    md = md.replace("\\'", "'")
    # Fix escaped tilde
    md = md.replace('\\~', '~')
    # Fix escaped backtick
    md = md.replace('\\`', '`')

    # Remove pandoc heading anchor IDs like {#la-te-x-output}
    md = re.sub(r'\s*\{#[a-zA-Z0-9_-]+\}\s*$', '', md, flags=re.MULTILINE)

    # Remove empty/spurious markdown artifacts
    md = re.sub(r'\[\]\(\)', '', md)  # empty links

    # Remove "Was this page helpful?" footer that appears on docs pages
    md = re.sub(r'\n*Was this page helpful\?\s*$', '', md)

    # Fix code blocks that have extra blank lines at start/end
    md = re.sub(r'```\n\s*\n', '```\n', md)
    md = re.sub(r'\n\s*\n```', '\n```', md)

    # Remove link attribute artifacts like {rel="noopener noreferrer" target="_blank"}
    md = re.sub(r'\{rel="[^"]*"\s+target="[^"]*"\}', '', md)

    # Fix "\`\`\` python" → "\`\`\`python" (pandoc adds space before language)
    md = re.sub(r'\`\`\`\s+(\w+)', r'\`\`\`\1', md)

    # Remove trailing whitespace on lines
    md = re.sub(r'[ \t]+\n', '\n', md)

    # Ensure exactly one newline at end of file
    md = md.rstrip('\n') + '\n'

    return md

# ── Main pipeline ────────────────────────────────────────────────────────────

def pipeline(input_path: Path, output_path: Path, keep_links: bool = True, raw: bool = False) -> str:
    """Run the full HTML → clean Markdown pipeline."""
    print(f"[1/7] Parsing HTML from {input_path}...")
    soup = parse_html(input_path)

    print("[2/7] Removing Wayback Machine artifacts...")
    remove_wayback_artifacts(soup)

    print("[3/7] Removing chrome (nav, scripts, styles, SVGs)...")
    remove_chrome(soup)

    print("[4/7] Extracting main content...")
    content = extract_main_content(soup)

    print("[5/7] Flattening content elements...")
    flatten_headings(content)
    flatten_callouts(content)
    flatten_code_blocks(content)
    flatten_accordions(content)
    clean_inline_code(content)
    clean_links(content)
    remove_style_and_class_attrs(content)
    unwrap_styled_divs(content)
    clean_empty_tags(content)

    # Get the cleaned HTML
    cleaned_html = str(content)

    if raw:
        # Save intermediate HTML for debugging
        raw_path = output_path.with_suffix(".cleaned.html")
        raw_path.write_text(cleaned_html, encoding="utf-8")
        print(f"  Saved intermediate HTML to {raw_path}")

    print("[6/7] Converting to Markdown...")
    try:
        md = html_to_markdown_pandoc(cleaned_html, keep_links=keep_links)
    except Exception as e:
        print(f"  Pandoc failed ({e}), using custom converter", file=sys.stderr)
        md = html_to_markdown_custom(content)

    print("[7/7] Post-processing Markdown...")
    md = postprocess_markdown(md)

    # Write output
    output_path.write_text(md, encoding="utf-8")
    print(f"Done! Wrote {len(md)} chars to {output_path}")
    return md

def main():
    parser = argparse.ArgumentParser(description="Convert saved HTML pages to clean Markdown")
    parser.add_argument("input", help="Input HTML file path")
    parser.add_argument("-o", "--output", help="Output Markdown file path (default: <input>.md)")
    parser.add_argument("--raw", action="store_true", help="Save intermediate cleaned HTML for debugging")
    parser.add_argument("--keep-links", action="store_true", default=True, help="Keep hyperlinks in output")
    parser.add_argument("--strip-links", action="store_true", help="Strip hyperlinks, keep only text")
    args = parser.parse_args()

    input_path = Path(args.input)
    if not input_path.exists():
        print(f"Error: Input file not found: {input_path}", file=sys.stderr)
        sys.exit(1)

    if args.output:
        output_path = Path(args.output)
    else:
        output_path = input_path.with_suffix(".md")

    keep_links = not args.strip_links

    pipeline(input_path, output_path, keep_links=keep_links, raw=args.raw)

if __name__ == "__main__":
    main()