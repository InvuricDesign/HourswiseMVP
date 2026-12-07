"""
Builds the mock SOW library in test-fixtures/mock-sows/.

Each document is designed to test one way real project documents go wrong.
Run: python3 scripts/mock-sows/generate.py   (needs python-docx, reportlab, Pillow)
All companies, people and emails are invented.
"""

import io
import os
import random
import textwrap

from docx import Document
from docx.shared import Pt
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import ListFlowable, ListItem, Paragraph, SimpleDocTemplate, Spacer, Table

OUT = os.path.join(os.path.dirname(__file__), "..", "..", "test-fixtures", "mock-sows")
os.makedirs(OUT, exist_ok=True)
random.seed(7)

# ----------------------------------------------------------------------------- helpers

def docx_file(name, blocks):
    d = Document()
    d.styles["Normal"].font.size = Pt(11)
    for kind, val in blocks:
        if kind == "h1":
            d.add_heading(val, level=1)
        elif kind == "h2":
            d.add_heading(val, level=2)
        elif kind == "p":
            d.add_paragraph(val)
        elif kind == "ul":
            for item in val:
                d.add_paragraph(item, style="List Bullet")
        elif kind == "table":
            t = d.add_table(rows=len(val), cols=len(val[0]))
            t.style = "Table Grid"
            for r, row in enumerate(val):
                for c, cell in enumerate(row):
                    t.cell(r, c).text = cell
        elif kind == "pagebreak":
            d.add_page_break()
    d.save(os.path.join(OUT, name))


def pdf_file(name, blocks):
    styles = getSampleStyleSheet()
    story = []
    for kind, val in blocks:
        if kind == "h1":
            story.append(Paragraph(val, styles["Heading1"]))
        elif kind == "h2":
            story.append(Paragraph(val, styles["Heading2"]))
        elif kind == "p":
            story.append(Paragraph(val, styles["BodyText"]))
        elif kind == "ul":
            story.append(ListFlowable([ListItem(Paragraph(i, styles["BodyText"])) for i in val], bulletType="bullet"))
        elif kind == "table":
            story.append(Table(val))
        story.append(Spacer(1, 4 * mm))
    SimpleDocTemplate(os.path.join(OUT, name), pagesize=A4).build(story)


def scanned_pdf(name, lines):
    """A PDF made only of page images, like a scanned paper SOW. No text layer."""
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf", 46)
    except OSError:
        font = ImageFont.load_default()
    pages, y, img, draw = [], 120, None, None
    for line in lines:
        if img is None or y > 3300:
            img = Image.new("L", (2480, 3508), 250)
            draw = ImageDraw.Draw(img)
            pages.append(img)
            y = 160
        for chunk in textwrap.wrap(line, 62) or [""]:
            draw.text((180 + random.randint(-3, 3), y), chunk, fill=random.randint(25, 60), font=font)
            y += 68
        y += 18
    # slight skew and noise so it looks scanned
    pages = [p.rotate(0.6, fillcolor=250).point(lambda v: v if random.random() > 0.002 else 120) for p in pages]
    pages[0].save(os.path.join(OUT, name), save_all=True, append_images=pages[1:], resolution=300)


# ----------------------------------------------------------------------------- 01 clean and complete

docx_file("01-clean-complete-sow.docx", [
    ("h1", "Statement of Work: Patient Booking Web App"),
    ("p", "Client: Northwind Dental Clinics Pvt Ltd. Supplier: Brightlane Digital. Version 1.2, 10 November 2026."),
    ("h2", "1. Background"),
    ("p", "Northwind Dental runs 14 clinics across Pune and Mumbai. Patients book by phone today, which causes missed calls and double bookings. Northwind wants an online booking web app linked to its existing practice management system, DentPro."),
    ("h2", "2. Objectives"),
    ("ul", ["Let patients book, reschedule and cancel appointments online, 24 hours a day.",
            "Cut phone bookings by 40 percent within three months of launch.",
            "Give front desk staff one calendar view across all chairs and dentists."]),
    ("h2", "3. Scope"),
    ("p", "In scope: a responsive patient web app, a staff admin portal, two way sync with DentPro, SMS and email reminders, and reporting on bookings and no shows. Out of scope: payments, native mobile apps, and changes to DentPro itself."),
    ("h2", "4. Deliverables"),
    ("table", [["ID", "Deliverable", "Description"],
               ["D1", "Discovery report", "Current booking process, user research with 10 patients and 6 staff, requirements list"],
               ["D2", "UX and UI designs", "High fidelity designs for patient app and staff portal, signed off by Northwind"],
               ["D3", "Patient booking app", "Search by clinic, dentist and treatment; book, reschedule, cancel"],
               ["D4", "Staff admin portal", "Calendar across chairs, manual bookings, block out time"],
               ["D5", "DentPro integration", "Two way sync of appointments and patient records every 5 minutes"],
               ["D6", "Reminders", "SMS and email reminders 24 hours and 2 hours before appointments"],
               ["D7", "Reports", "Bookings, cancellations and no shows by clinic and week"],
               ["D8", "Training and handover", "Two staff training sessions, admin guide, source code handover"]]),
    ("h2", "5. Timeline and milestones"),
    ("p", "Project start: 5 January 2027. Go live: 30 April 2027."),
    ("table", [["Milestone", "Date", "Sign off by"],
               ["M1 Discovery complete", "23 January 2027", "Northwind Operations Head"],
               ["M2 Designs approved", "20 February 2027", "Northwind Operations Head"],
               ["M3 Integration tested with DentPro", "26 March 2027", "Northwind IT Manager"],
               ["M4 User acceptance testing complete", "16 April 2027", "Northwind Operations Head"],
               ["M5 Go live in all 14 clinics", "30 April 2027", "Northwind Managing Director"]]),
    ("h2", "6. Team"),
    ("ul", ["Brightlane: 1 project manager, 1 UX designer, 2 frontend developers, 1 backend developer, 1 QA engineer.",
            "Northwind: Operations Head (product owner), IT Manager (DentPro access), 2 front desk leads for testing."]),
    ("h2", "7. Client contacts"),
    ("table", [["Name", "Role", "Email"],
               ["Meera Kulkarni", "Operations Head, product owner", "meera.kulkarni@northwind-dental.example"],
               ["Rohan Shah", "IT Manager", "rohan.shah@northwind-dental.example"],
               ["Dr. Anil Desai", "Managing Director, final approver", "anil.desai@northwind-dental.example"]]),
    ("h2", "8. Budget"),
    ("p", "Fixed price of INR 38,00,000 excluding GST, paid 20 percent at start, 30 percent at M2, 30 percent at M4 and 20 percent at go live."),
    ("h2", "9. Acceptance criteria"),
    ("ul", ["A patient can book an appointment in under 2 minutes on a mobile browser.",
            "Bookings appear in DentPro within 5 minutes.",
            "Reminders are sent at the right times for 99 percent of appointments in a two week test.",
            "No critical or high severity defects open at go live."]),
    ("h2", "10. Assumptions and dependencies"),
    ("ul", ["Northwind provides DentPro API access by 12 January 2027.",
            "Northwind provides the SMS gateway account.",
            "Northwind gives design feedback within 3 working days of each review."]),
])

# ----------------------------------------------------------------------------- 02 one page brief

docx_file("02-one-page-brief.docx", [
    ("h1", "New website for Crumb & Co"),
    ("p", "Hi team, as discussed on the call. We are a small bakery with two shops in Koregaon Park. Our current website is very old and does not work on phones."),
    ("p", "We want a new website that shows our menu, lets people order cakes for pickup, and has our story and photos. It should look premium. We would like it live before Diwali if possible."),
    ("p", "Budget is flexible but we are a small business. Let us know what you need from us. Thanks, Priyanka"),
])

# ----------------------------------------------------------------------------- 03 long and messy

LEGAL = [
    "Confidentiality. Each party shall keep confidential all information disclosed by the other party that is marked confidential or would reasonably be understood to be confidential, and shall not disclose it to any third party without prior written consent, save as required by law.",
    "Intellectual property. Upon receipt of full payment, all intellectual property rights in the deliverables shall vest in the Client, excluding pre existing materials of the Supplier, which are licensed to the Client on a non exclusive, perpetual, royalty free basis.",
    "Limitation of liability. Neither party shall be liable for indirect or consequential loss. The total liability of the Supplier under this agreement shall not exceed the fees paid in the twelve months preceding the claim.",
    "Termination. Either party may terminate this agreement on thirty days written notice. On termination the Client shall pay for all work completed up to the date of termination.",
    "Governing law. This agreement is governed by the laws of India and the courts of Mumbai shall have exclusive jurisdiction.",
    "Force majeure. Neither party shall be liable for delay caused by events beyond its reasonable control, including natural disasters, pandemics, war, strikes and failures of public utilities.",
    "Data protection. The Supplier shall process personal data only on documented instructions of the Client and in line with the Digital Personal Data Protection Act, 2023.",
    "Non solicitation. Neither party shall solicit for employment any employee of the other party engaged in the services during the term and for twelve months after.",
    "Warranties. The Supplier warrants that the services will be performed with reasonable skill and care in line with good industry practice.",
    "Insurance. The Supplier shall maintain professional indemnity insurance of not less than INR 2 crore during the term.",
]
REQS = [
    ("Policy admin", "Agents can create, renew and endorse motor insurance policies, with premium calculated from the existing rating engine."),
    ("Claims intake", "Customers can register a motor claim online with photos and a FIR copy, and receive a claim number by SMS."),
    ("Claims triage", "Claims under INR 50,000 with complete documents are auto routed to fast track; others go to a surveyor queue."),
    ("Surveyor app", "Surveyors see assigned claims on a mobile friendly web page, upload assessment and photos, and mark inspection complete."),
    ("Payments", "Approved claims are paid through the bank's NEFT integration with maker checker approval."),
    ("Customer portal", "Customers can view policies, download documents, track claims and update contact details."),
    ("Reporting", "Management dashboards on policies sold, claims ratio, turnaround time and pending claims by region."),
    ("Legacy migration", "Migrate 2.3 lakh active policies and 4 years of claims history from the AS400 system."),
    ("Security", "Single sign on for staff using Azure AD; customer login with OTP; audit trail on every policy and claim change."),
    ("Performance", "Pages load within 3 seconds at 2,000 concurrent users during renewal season."),
]
long_blocks = [
    ("h1", "MASTER SERVICES AGREEMENT AND STATEMENT OF WORK No. 4 (DRAFT v0.9, TRACKED CHANGES ACCEPTED)"),
    ("p", "Between Kestrel General Insurance Limited (the Client) and Orbis Systems Private Limited (the Supplier). Effective date: to be confirmed on signing."),
]
for part in range(1, 5):
    long_blocks.append(("h2", f"Part {part}: General terms (applies to all Statements of Work)"))
    for i, clause in enumerate(LEGAL * 5):
        long_blocks.append(("p", f"{part}.{i + 1} {clause}"))
long_blocks += [
    ("h2", "Schedule A: Commercials"),
    ("p", "Rate card: Project manager INR 9,500 per day; Solution architect INR 14,000 per day; Developer INR 7,000 per day; QA INR 5,500 per day. Travel at actuals with prior approval. Invoices monthly in arrears, payable in 45 days."),
    ("h2", "Schedule B: Statement of Work No. 4, Motor Insurance Platform Modernisation"),
    ("p", "The project will replace the motor insurance policy and claims modules of the legacy AS400 system with a modern web platform. The programme is expected to begin in February 2027 and run for approximately 9 months, subject to the outcome of discovery, with go live phased by region (West first, then North, then South and East)."),
]
for i, (title, text) in enumerate(REQS * 2):
    long_blocks.append(("p", f"Requirement B.{i + 1} ({title}): {text} Priority: {'Must' if i % 3 else 'Should'}."))
long_blocks += [
    ("p", "Phase plan (indicative): Discovery 6 weeks; Design 8 weeks; Build in four sprints of 4 weeks each per module group; System integration testing 6 weeks; UAT 4 weeks; Regional rollout 2 weeks per region."),
    ("p", "Key milestones: Discovery sign off; Architecture approval by Client IT Security; Policy admin MVP for West region; Claims MVP; Data migration dry run 1 and 2; Go live West; Go live remaining regions; Hypercare exit after 6 weeks."),
    ("h2", "Schedule C: Governance"),
    ("p", "Weekly status meeting chaired by the Client's Head of Digital, Sanjay Iyer (sanjay.iyer@kestrel-insurance.example). Monthly steering committee with the Chief Operating Officer. Change requests follow the process in Part 2 clause 2.14."),
]
for part in range(5, 9):
    long_blocks.append(("h2", f"Appendix {part}: Supplier policies"))
    for i, clause in enumerate(LEGAL * 5):
        long_blocks.append(("p", f"A{part}.{i + 1} {clause}"))
long_blocks.append(("p", "Note: requirements B.11 to B.20 restate B.1 to B.10 from the previous draft and should be read as the same requirements. To be cleaned up before signing."))
docx_file("03-long-messy-sow.docx", long_blocks)

# ----------------------------------------------------------------------------- 04 scanned

scanned_pdf("04-scanned-sow.pdf", [
    "STATEMENT OF WORK",
    "Client: Sahyadri Cold Chain Logistics. Supplier: Fernhill Tech.",
    "Project: Warehouse temperature monitoring dashboard.",
    "Start date: 1 February 2027. End date: 31 May 2027.",
    "Deliverables:",
    "1. Sensor data ingestion from 120 temperature sensors across 4 warehouses.",
    "2. Live dashboard with alerts when temperature goes outside the allowed range.",
    "3. Daily compliance report for food safety audits.",
    "4. Mobile friendly alert page for shift supervisors.",
    "Milestones: Design sign off 1 March 2027. Pilot in Chakan warehouse 15 April 2027. All warehouses live 31 May 2027.",
    "Budget: INR 22,00,000 plus taxes.",
    "Client contact: Kavita Joshi, Operations Manager, kavita.joshi@sahyadri-coldchain.example",
    "Signed: ________________    Date: ____________",
])

# ----------------------------------------------------------------------------- 05 PRD, not a SOW (text PDF)

pdf_file("05-prd-not-sow.pdf", [
    ("h1", "Product Requirements: Team Expense Splitter (v0.3)"),
    ("p", "Owner: Product team. Status: draft for engineering review. No dates or budget have been agreed."),
    ("h2", "Problem"),
    ("p", "Friends sharing trips and flats track who paid what in spreadsheets and chat threads, and settling up is slow and awkward."),
    ("h2", "Users"),
    ("ul", ["Group organiser who creates the group and invites others", "Group member who adds expenses and settles up"]),
    ("h2", "User stories"),
    ("ul", ["As an organiser I can create a group and invite members by phone number.",
            "As a member I can add an expense with amount, payer and who it is split between.",
            "As a member I can split equally, by percentage or by exact amounts.",
            "As a member I can see who owes whom with the fewest payments needed.",
            "As a member I can mark a debt as settled, or pay through UPI.",
            "As an organiser I can export the group's expenses as a spreadsheet."]),
    ("h2", "Non functional requirements"),
    ("ul", ["Works on Android and iPhone browsers", "Balances update within 2 seconds", "Supports INR first, other currencies later"]),
    ("h2", "Open questions"),
    ("ul", ["Do we need a native app for launch?", "Which UPI provider?", "Do we charge for groups over 20 people?"]),
])

# ----------------------------------------------------------------------------- 06 non software

docx_file("06-marketing-campaign-sow.docx", [
    ("h1", "Scope of Work: Diwali 2027 Campaign"),
    ("p", "Client: Saanjh Home Decor. Agency: Pepper & Ink Creative. Prepared 2 June 2027."),
    ("h2", "Objective"),
    ("p", "Grow online sales by 35 percent over the Diwali period (1 October to 5 November 2027) compared with last year, and launch the new Saanjh Lights collection."),
    ("h2", "What we will deliver"),
    ("ul", ["Campaign idea and key visual, with two rounds of revisions",
            "Product photo shoot of 40 products and a 60 second brand film",
            "Instagram and Facebook content calendar with 45 posts and 30 reels",
            "Influencer programme with 12 home decor creators",
            "Performance marketing on Meta and Google with a media budget of INR 18 lakh managed by the agency",
            "Email and WhatsApp campaigns to the existing customer list",
            "Weekly performance reports and a final campaign report"]),
    ("h2", "Timeline"),
    ("p", "Campaign idea presentation by 1 July 2027. Shoot in the first week of August. All creatives approved by 10 September. Campaign live 1 October to 5 November. Final report by 20 November 2027."),
    ("h2", "Fees"),
    ("p", "Agency fee INR 9,50,000 plus GST. Media budget billed separately at actuals."),
    ("h2", "Contacts"),
    ("p", "Saanjh: Neha Kapoor, Brand Manager, neha@saanjh-home.example. Pepper & Ink: Arjun Rao, Account Director."),
])

# ----------------------------------------------------------------------------- 07 no dates, no budget, no contacts

docx_file("07-no-dates-no-budget.docx", [
    ("h1", "SOW: Inventory and Order Management for Greenleaf Organics"),
    ("p", "Greenleaf sells organic groceries through 3 stores and a website. Stock is tracked in spreadsheets and orders from the website are entered by hand."),
    ("h2", "Scope"),
    ("ul", ["Central inventory across 3 stores and the warehouse",
            "Website orders flow straight into inventory and picking lists",
            "Low stock alerts and suggested reorder quantities",
            "Supplier purchase orders",
            "Barcode scanning for receiving and picking"]),
    ("h2", "Deliverables"),
    ("ul", ["Requirements and process maps", "Designs for the inventory and order screens", "Working system in all locations", "Staff training"]),
    ("h2", "Timeline"),
    ("p", "To be agreed after the discovery workshop."),
    ("h2", "Commercials"),
    ("p", "TBD. Supplier to share an estimate after discovery."),
])

# ----------------------------------------------------------------------------- 08 contradictory

docx_file("08-contradictory-sow.docx", [
    ("h1", "Statement of Work: Field Service Scheduling"),
    ("p", "Client: Voltline Electricals. Supplier: Corecraft Labs."),
    ("h2", "Summary"),
    ("p", "Corecraft will build a scheduling tool for Voltline's 60 field technicians, delivering four items: a dispatcher console, a technician web app, customer SMS notifications and a monthly utilisation report. The total fee is INR 24,00,000."),
    ("h2", "Timeline"),
    ("p", "The project starts on 15 March 2027 and ends on 28 February 2027."),
    ("table", [["Milestone", "Date"],
               ["Designs approved", "12 April 2027"],
               ["Technician app pilot", "30 May 2027"],
               ["Full rollout", "15 July 2027"]]),
    ("h2", "Detailed deliverables"),
    ("ul", ["Dispatcher console with drag and drop job assignment",
            "Technician web app with job list, navigation and photo upload",
            "Customer notifications by SMS and WhatsApp",
            "Inventory tracking of spare parts in technician vans",
            "Integration with Voltline's Tally accounts for invoicing"]),
    ("h2", "Fees"),
    ("p", "Fixed fee of INR 31,50,000 plus GST, invoiced in three equal instalments."),
    ("h2", "Out of scope"),
    ("p", "Integration with accounting software is out of scope for this phase."),
])

# ----------------------------------------------------------------------------- 09 not a project document

docx_file("09-not-a-sow.docx", [
    ("h1", "Minutes: Monthly Society Committee Meeting"),
    ("p", "Date: 3 November 2026. Present: Secretary, Treasurer, 6 members."),
    ("ul", ["Water tank cleaning done on 28 October. Next cleaning in April.",
            "Two parking complaints from Wing B. Secretary to put up a notice.",
            "Diwali celebration expenses came to INR 46,200, within budget.",
            "Lift maintenance contract renewal due in December. Treasurer to collect three quotes.",
            "Next meeting on 1 December 2026 at 7 pm in the clubhouse."]),
])

# ----------------------------------------------------------------------------- 10 internal project, plain text

with open(os.path.join(OUT, "10-internal-project-brief.txt"), "w") as f:
    f.write(textwrap.dedent("""\
        INTERNAL PROJECT BRIEF: Move payroll to the new HR system

        Owner: Finance and HR, Invuric Technologies (internal, no client)

        Why: Payroll runs in spreadsheets and an old desktop tool. Errors in leave deductions cost us about 6 hours every month to fix.

        What needs to happen:
        - Pick an HR and payroll system (shortlist: Keka, greytHR, Zoho People)
        - Clean and import employee records for 48 employees
        - Set up salary structures, leave policies and tax declarations
        - Run two months of parallel payroll in the old and new systems
        - Train managers on leave approvals
        - Switch off the old tool

        When: we want the first live payroll in the new system for April 2027 salaries, paid on 30 April.
        Budget: up to INR 3 lakh for the first year of software, no external consultants.
        People: Shreya (HR lead), Vikram (Finance), one IT person part time.
        """))

print("Wrote:", sorted(os.listdir(OUT)))
