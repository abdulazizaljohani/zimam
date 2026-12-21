"""Generate only synthetic workbooks in an external test folder."""
from openpyxl import Workbook
from pathlib import Path
import sys
d=Path(sys.argv[1])
d.mkdir(parents=True,exist_ok=True)
book=Workbook()
sheet=book.active
sheet.title='سندات'
sheet.append(['المصدر','رقم السند','صافي كجم','أجرة السند','سعر الطن','السماح كجم','الحالة','ملاحظة'])
sheet.append(['مصنع الاختبار',73,30000,3000,100,100,'مسلم','تدريب'])
sheet['B2'].number_format='00000'
sheet.append(['مصنع الاختبار','00074',23000,1290.01,100,0,'مسلم','تدريب'])
invoices=book.create_sheet('الفواتير')
invoices.append(['المصدر','رقم السند','الوزن المفوتر كجم','الحالة'])
invoices.append(['مصنع الاختبار','٠٠٠٧٣',27500,'صادرة'])
book.save(d/'training.xlsx')
sheet['D2']='=1+1'
book.save(d/'computed.xlsx')
if '--bulk' in sys.argv:
    bulk=Workbook(write_only=True)
    ways=bulk.create_sheet('السندات')
    ways.append(['سندات اختبار محلية'])
    ways.append(['المصدر','رقم السند','صافي كجم','أجرة السند','سعر الطن','السماح كجم','الحالة','غير مربوط'])
    inv=bulk.create_sheet('الفواتير')
    inv.append(['فواتير تدريبية'])
    inv.append(['المصدر','رقم السند','الوزن المفوتر كجم','الحالة'])
    for i in range(1,6001):
        ways.append(['مصنع التدريب',f'{i:05d}',30000,3000,100,100,'مسلم','اختبار'])
        if i>2: inv.append(['مصنع التدريب',f'{i:05d}',27500 if i==73 else 30000,'صادرة'])
    bulk.save(d/'synthetic-6000.xlsx')
