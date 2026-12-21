"""Release audit of the synthetic 60-day export. No application imports or writes.
Keep the literal posting claim separate from the observed row range and count.
"""
from collections import Counter, defaultdict
from decimal import Decimal
import hashlib
import json
from pathlib import Path
import sys

from openpyxl import load_workbook


def check(condition, reason):
    if not condition:
        raise ValueError(reason)


def cents(value):
    n = Decimal(str(value)) * 100
    check(n.is_finite() and n >= 0 and n == int(n), 'invalid halala amount')
    return int(n)


def transactions(book, sheet):
    for row in book[sheet].iter_rows(min_row=4, values_only=True):
        if row[0] != 'الإجمالي':
            yield row


def expected_posts(book):
    # All entries except the two documented wallet opening balances are
    # reconstructed from independent operational sheets and their references.
    expected = defaultdict(Counter)
    classes = {}
    counts = Counter()

    def add(kind, ref, account, amount, plate='0', trip=''):
        check(ref and amount and classes.setdefault(ref, kind) == kind, 'cross-source entry number')
        expected[ref][account, amount, plate, trip] += 1
        counts[kind] += 1

    for ref, value in [('1001', 200000), ('1002', 1200000)]:
        add('opening', ref, '11020010', cents(value))
        add('opening', ref, '31010001', -cents(value))

    trips = defaultdict(list)
    trip_refs = set()
    for row in transactions(book, 'الرحلات'):
        number, plate, net, inv, trip = row[0], row[2], cents(row[10]), row[12], row[13]
        check(trip == 'TRIP-' + number and trip not in trip_refs, 'missing or duplicate trip number')
        trip_refs.add(trip)
        if inv:
            trips[inv].append((trip, plate, net))
    check(len(trip_refs) == 6000, 'incomplete trip sheet')
    invoices = set()
    for row in transactions(book, 'فواتير العملاء'):
        inv, ref = row[0], row[11]
        net, vat, gross = map(cents, row[5:8])
        group = trips.pop(inv, [])
        check(len(group) == row[3] and group and inv not in invoices, 'wrong invoice membership')
        invoices.add(inv)
        check(gross == net + vat and vat == (15 * net + 50) // 100, 'invoice VAT')
        delta = sum(t[2] for t in group) - net
        if inv == 'TRN-1':
            check(len(group) == 1 and group[0][0] == 'TRIP-00073' and delta == 24000,
                  'missing synthetic short billing of 240 SAR')
        else:
            check(delta == 0, 'unexpected invoice gap')
        add('sales', ref, '11030155', gross)
        add('sales', ref, '23050002', -vat)
        add('sales', ref, '22020002', -net // 10)
        for trip, plate, amount in group:
            booked = net if inv == 'TRN-1' else amount
            check(booked % 10 == 0, 'unexpected commission rounding')
            add('sales', ref, '601010002', -booked, plate, trip)
            add('sales', ref, '53020009', booked // 10, plate, trip)
    check(not trips and len(invoices) == 348 and 'TRN-1' in invoices, 'unmatched sales documents')

    days = {}
    fuel = Counter()
    for row in transactions(book, 'الديزل'):
        date, plate, trip, amount, ref = row[1], row[2], row[4], cents(row[9]), row[10]
        check(trip in trip_refs and days.setdefault(date, ref) == ref, 'wrong daily fuel reference')
        add('fuel', ref, '53020008', amount, plate, trip)
        fuel[ref] += amount
    check(len(days) == len(fuel) == 60, 'expected one daily fuel entry for each day')
    for ref, total in fuel.items():
        add('fuel', ref, '11020010', -total)
    for row in transactions(book, 'فواتير الموردين'):
        ref, value = row[10], cents(row[7])
        add('suppliers', ref, '53020006', value, row[3])
        add('suppliers', ref, '21010002', -value, row[3])
    for row in transactions(book, 'التحصيل'):
        check(row[3] in invoices, 'orphan collection')
        ref, value = row[7], cents(row[6])
        add('collections', ref, row[5], value)
        add('collections', ref, '11030155', -value)
    return expected, counts


def compare(expected, actual):
    check(expected.keys() == actual.keys(), 'missing or unexpected journal entry')
    for ref, lines in expected.items():
        check(lines == actual[ref], 'journal accounts, amounts, truck or trip references differ')
        check(sum(leg[1] * count for leg, count in actual[ref].items()) == 0, 'unbalanced journal entry')


def audit(filename):
    book = load_workbook(filename, read_only=True, data_only=True)
    try:
        check(len(book.sheetnames) == 14, 'wrong workbook')
        expected, counts = expected_posts(book)
        sheet = book['اليومية']
        rows = sheet.iter_rows(values_only=True)
        titles = [next(rows) for _ in range(3)]
        check(all(row[0] for row in titles) and titles[2][0] == 'القيد' and
              tuple(titles[2][6:8]) == ('مدين', 'دائن'), 'unexpected headers')
        actual = defaultdict(Counter)
        debits = credits = 0
        footer = None
        for number, row in enumerate(rows, 4):
            check(footer is None, 'rows after total')
            if row[0] == 'الإجمالي':
                footer = number
                check(debits == credits == cents(row[6]) == cents(row[7]), 'subtotal mismatch')
                continue
            d, c = map(cents, row[6:8])
            check(bool(d) != bool(c), 'each line must be a debit or a credit')
            debits += d
            credits += c
            actual[row[0]][row[4], d-c, row[8], row[9] or ''] += 1
        compare(expected, actual)
        summary = {r[0]: int(r[2]) for r in transactions(book, 'الملخص')}
        check(footer == sheet.max_row and footer - 4 == sum(counts.values()) == summary['اليومية'],
              'sheet extent, transaction count and workbook directory disagree')
        # A missing balanced pair would fool a debit-versus-credit check. The
        # source reconciliation must still reject it, and a duplicate pair.
        rejected = []
        for label, change in [('missing', -1), ('duplicated', 1)]:
            altered = dict(actual)
            altered['1001'] = Counter({k: v + change for k, v in actual['1001'].items()})
            try:
                compare(expected, altered)
            except ValueError:
                rejected.append(label)
        check(len(rejected) == 2, 'failed negative control')
        return {'sha256': hashlib.sha256(filename.read_bytes()).hexdigest(), 'headerRows': len(titles),
                'firstDataRow': 4, 'lastDataRow': footer - 1, 'totalRow': footer, 'linesBySource': counts,
                'postingLines': sum(counts.values()), 'entries': len(actual), 'debitHalala': debits,
                'creditHalala': credits, 'rejectedControls': rejected,
                'reportPostingClaim': 19284, 'claimMatches': sum(counts.values()) == 19284}
    finally:
        book.close()


if __name__ == '__main__':
    print(json.dumps(audit(Path(sys.argv[1])), indent=2))
