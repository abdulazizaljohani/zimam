"""Generate only fictional receipts. Never use an actual company or driver document."""
import json
import sys
import subprocess
import hashlib
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from reportlab import rl_config
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader

out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
fields = [
    "WEIGHBRIDGE", "Ticket No: 00071", "Plate: 1234", "Date: 17/12/2026",
    "Gross Weight: 40000 kg", "Tare Weight: 12000 kg", "Net Weight: 28000 kg"
]
image = Image.new("RGB", (920, 700), "#f7faf9")
draw = ImageDraw.Draw(image)
draw.rounded_rectangle((20, 20, 900, 680), radius=32, fill="white", outline="#d2dbdc", width=3)
draw.rounded_rectangle((36, 36, 884, 155), radius=22, fill="#034c47")
def font(weight, size):
    try:
        return ImageFont.truetype("DejaVuSans" + weight + ".ttf", size)
    except OSError:
        return ImageFont.load_default(size=size)

draw.text((66, 60), fields[0], font=font("-Bold", 48), fill="white")
draw.text((671, 72), "QA  /  01", font=font("-Bold", 30), fill="#f2ce86")
for n, field in enumerate(fields[1:]):
    name, value = field.split(": ")
    y = 178 + 70 * n
    draw.text((65, y), name, fill="#3e5653", font=font("", 33))
    draw.text((522, y), value, fill="#103b39", font=font("-Bold", 35))
    draw.line((65, y+52, 855, y+52), fill="#d6dfdd", width=2)
draw.text((65, 610), "SYNTHETIC RECORD   /   TEST ONLY", font=font("-Bold", 24), fill="#057763")
for ext in ["png", "jpg", "webp"]:
    image.save(out / ("ticket." + ext), quality=91)
image.rotate(0).save(out / "same-image.png", compress_level=1)
other = image.copy()
ImageDraw.Draw(other).text((518, 606), "B", font=font("-Bold", 28), fill="#155555")
other.save(out / "second.png")
fuel = Image.new("RGB", (840, 625), "white")
pen = ImageDraw.Draw(fuel)
for n, text in enumerate(["DIESEL   /   TEST ONLY", "Invoice No: F-001", "Trip No: 00071", "Plate: 1234",
                          "Date: 17/12/2026", "Liters: 75.00", "Total: SAR 90.00"]):
    pen.text((50, 32 + 80 * n), text, font=font("-Bold" if n == 0 else "", 41), fill="#035045")
fuel.save(out / "diesel.png")
def pdf(name, pages, *, ascii85=True, compression=True):
    rl_config.useA85 = ascii85
    path = out / name
    doc=canvas.Canvas(str(path),pagesize=(460,350),invariant=1,pageCompression=int(compression))
    doc.setTitle("QA - Synthetic weighbridge ticket")
    for page in pages:
        if page=="image":
            doc.drawImage(ImageReader(image),0,0,width=460,height=350)
        elif page!="blank":
            doc.setFont("Helvetica-Bold",22)
            doc.setFillColorRGB(0.02,0.31,0.27)
            doc.drawString(24,300,"WEIGHBRIDGE")
            doc.setFont("Helvetica",13)
            doc.drawString(292,300,"SYNTHETIC ONLY")
            doc.line(24,285,435,285)
            doc.setFont("Helvetica",18)
            for i,s in enumerate(fields[1:]):
                doc.drawString(24,250-i*38,s.replace("00071",page))
        doc.showPage()
    doc.save()
    raw=path.read_bytes()
    assert raw.startswith(b"%PDF-") and raw.strip().endswith(b"%%EOF")
    if ascii85 and compression:
        assert b"/ASCII85Decode /FlateDecode" in raw
    extracted=subprocess.check_output(["pdftotext","-layout",str(path),"-"]).decode().strip()
    if pages==["image"] or pages==["blank"]:
        assert not extracted
    else:
        for s in pages:
            if s not in ("image","blank"):
                assert s in extracted
    info=subprocess.check_output(["pdfinfo",str(path)]).decode()
    assert int(next(line for line in info.splitlines() if line.startswith("Pages:")).split(":")[1])==len(pages)
    return raw

raw=pdf("text.pdf",["00071"])
pdf("plain.pdf",["00071"],compression=False)
pdf("deflate.pdf",["00071"],ascii85=False)
pdf("scanned.pdf",["image"])
pdf("mixed.pdf",["00071","image","00073"])
pdf("blank.pdf",["blank"])
(out/"truncated.pdf").write_bytes(raw[:raw.rfind(b"startxref")])
(out/"damaged.pdf").write_bytes(b"%PDF-1.4\nThis is a deliberately incomplete QA document.\n%%EOF\n")
(out/"table.csv").write_text("plate,day\n1234,2026-12-17\n",encoding="utf-8-sig")
(out/"readme.txt").write_text("QA - local synthetic accounting data only\n",encoding="utf-8")
# A valid OOXML workbook with inline strings, and its UTF-8 CSV equivalent.
import csv
from datetime import datetime
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo
from openpyxl import Workbook, load_workbook
import re
headers = ["رقم السند", "تاريخ التحميل", "اسم العميل", "اسم السائق", "رقم اللوحة",
           "مصنع التحميل", "وجهة التنزيل", "الوزن فارغ", "الوزن ممتلئ", "الوزن الصافي", "سعر الطن"]
trip = ["00073", "17/12/2026", "منشأة الاختبار", "سائق تجريبي", "1234",
        "القصيم", "حائل", "12", "40", "28", "١٠٫٢٥"]
book = Workbook()
book.properties.created = datetime(2026, 12, 17, 9)
book.active.title = "سندات الميزان"
book.active.append(headers)
book.active.append(trip)
buffer = BytesIO()
book.save(buffer)
with ZipFile(buffer) as z, ZipFile(out/"trips.xlsx", "w") as target:
    for entry in z.namelist():
        data = z.read(entry)
        if entry == "docProps/core.xml":
            data = re.sub(b"(<dcterms:modified[^>]*>).*?(</dcterms:modified>)", rb"\g<1>2026-12-17T09:00:00Z\g<2>", data)
        target.writestr(ZipInfo(entry, (2026, 12, 17, 9, 0, 0)), data, ZIP_DEFLATED)
assert list(load_workbook(out/"trips.xlsx").active.values)[1] == tuple(trip)
for name, records in [
    ("trips", [headers, trip]),
    ("rate", [headers, trip[:-1]+["10x25"]]),
    ("same", [headers, trip, trip]),
    ("bad_weight", [headers, trip[:9]+["28x0"]+trip[10:]]),
    ("mismatch", [headers, trip[:9]+["29"]+trip[10:]]),
    ("derived", [headers, trip[:9]+[""]+trip[10:]]),
    ("other", [headers+["companyId"], trip+["QA-OTHER"]]),
    ("origin", [headers, trip, trip[:5]+["الرياض"]+trip[6:]]),
    ("missing", [headers, [""]+trip[1:]])
]:
    with (out/(name+".csv")).open("w", encoding="utf-8-sig", newline="") as f:
        csv.writer(f).writerows(records)

(out/"fixtures.json").write_text(json.dumps({p.name:hashlib.sha256(p.read_bytes()).hexdigest()
    for p in sorted(out.iterdir()) if p.is_file() and p.name!="fixtures.json"},indent=2)+"\n")
