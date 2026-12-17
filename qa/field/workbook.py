"""Read the actual downloaded ZIP and cells with an independent standard library reader."""
from collections import Counter
from decimal import Decimal
from json import dumps
from sys import argv
from xml.etree import ElementTree as ET
from zipfile import ZipFile

def rows(z, sheet_id):
    with z.open(f"xl/worksheets/sheet{sheet_id}.xml") as stream:
        for _, row in ET.iterparse(stream, events=("end",)):
            if not row.tag.endswith("}row"):
                continue
            cells = [c.findtext("{*}v") if c.find("{*}v") is not None
                     else c.findtext("{*}is/{*}t", "") for c in row]
            if int(row.get("r")) > 3 and cells[0] != "الإجمالي":
                yield cells
            row.clear()

with ZipFile(argv[1]) as book:
    assert book.testzip() is None
    sheets = {s.get("name"):s.get("sheetId") for s in ET.fromstring(book.read("xl/workbook.xml")).findall(".//{*}sheet")}
    if argv[2:3]==["--ticket"]:
        assert list(sheets)==["سندات الميزان"]
        print(dumps(list(rows(book,1)),ensure_ascii=False))
    elif argv[2:3]==["--posted"]:
        cols=(16,17,18) if argv[3]=="trips" else (14,)
        posted=[[int(Decimal(row[col])*100) for col in cols] for row in rows(book,1)
                if any(v.startswith("CELL-") for v in row[:2])]
        print(dumps({"posted":posted}))
    elif "الملخص" not in sheets:
        text = b"\n".join(book.read(n) for n in book.namelist() if n.startswith("xl/worksheets/"))
        print(dumps({"markers":[word for word in argv[2:] if word.encode() in text],"sheets":len(sheets)}))
    else:
        counts = {name:sum(1 for _ in rows(book, key)) for name,key in sheets.items()}
        summary = {row[0]:int(row[2]) for row in rows(book,sheets["الملخص"])}
        lines = Counter()
        for row in rows(book, sheets["اليومية"]):
            lines[row[0]] += Decimal(row[6]) - Decimal(row[7])
        data=list(rows(book,sheets["الرحلات"]))
        trips = {r[13] for r in data}
        route_counts=Counter(r[4]+" → "+r[5] for r in data)
        points = Counter(r[3] for r in rows(book,sheets["التتبع"]))
        print(dumps({"counts":counts,"routeCounts":route_counts,"directoryMatches":summary=={k:v for k,v in counts.items() if k!="الملخص"},
                     "entries":len(lines),"imbalances":sum(v!=0 for v in lines.values()),
                     "tripIds":len(trips),"orphanGPS":len(points.keys()-trips),"fixCounts":dict(Counter(points.values()))},ensure_ascii=False))
