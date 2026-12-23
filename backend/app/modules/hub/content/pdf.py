"""Bounded text extraction in a short-lived Linux process."""

if __name__ == "__main__":
    import resource, base64, sys, io

    resource.setrlimit(resource.RLIMIT_AS, (512 * 1024**2,) * 2)
    resource.setrlimit(resource.RLIMIT_CPU, (6, 6))
    from pypdf import PdfReader

    reader = PdfReader(
        io.BytesIO(base64.b64decode(sys.stdin.buffer.read(5200001), validate=True))
    )
    left = 400000
    for i, page in enumerate(reader.pages):
        if i >= 100 or not left:
            break
        text = (page.extract_text() + "\n")[:left]
        sys.stdout.buffer.write(text.encode())
        left -= len(text)
