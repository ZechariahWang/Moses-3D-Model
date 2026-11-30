"""Pull the embedded JPEG figures out of a PDF using only the standard library.

  python -I scripts/extract_pdf_images.py "Lab 8.pdf" public/ref levator
"""
import re
import sys


def main():
    pdf_path = sys.argv[1]
    out_dir = sys.argv[2]
    prefix = sys.argv[3]
    with open(pdf_path, "rb") as handle:
        data = handle.read()

    count = 0
    for match in re.finditer(rb"obj\s*<<(.*?)>>\s*stream\r?\n", data, re.DOTALL):
        header = match.group(1)
        if b"/Image" not in header or b"/DCTDecode" not in header:
            continue
        length_match = re.search(rb"/Length\s+(\d+)(?!\s+\d+\s+R)", header)
        start = match.end()
        if length_match is not None:
            end = start + int(length_match.group(1))
        else:
            end = data.index(b"endstream", start)
        width = re.search(rb"/Width\s+(\d+)", header)
        height = re.search(rb"/Height\s+(\d+)", header)
        count += 1
        out_path = out_dir + "/" + prefix + "-" + str(count) + ".jpg"
        with open(out_path, "wb") as handle:
            handle.write(data[start:end])
        print(out_path, width.group(1).decode(), "x", height.group(1).decode(), end - start, "bytes")
    print("images:", count)


main()
