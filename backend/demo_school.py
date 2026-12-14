"""
Namunaviy (demo) maktab: o'qituvchi bir bosishda tayyor ma'lumotli sinov maktabini ochadi va
har bo'lim qanday ishlashini o'z ko'zi bilan ko'radi.

Hamma narsa soxta, lekin real ko'rinishda: xodimlar (direktor, zam direktor, moliyachi, komendant,
fan o'qituvchilari), sinflar va fan guruhi, o'quvchilar, smena va o'quv reja asosida avtomatik
tuzilgan dars jadvali, oxirgi 30 kunlik davomat, test natijalari, online topshiriqlar va javoblar,
chorak baholari, o'qish to'lovlari (qarzdorlar, chegirma, muzlatish), xarajatlar, yotoqxona,
e'lonlar, ota-ona xabari, o'quvchi kabineti logini.

Soxta xodimlarning Telegram ID'si manfiy — ularga bot hech qachon xabar yubormaydi.
Ma'lumot tasodifiy, lekin urug' (seed) bilan: har safar bir xil chiqadi.
"""

from __future__ import annotations

import json
import random
from datetime import date, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .database import (
    Assignment, AssignmentSubmission, Attendance, AttendanceMark, AuditLog, ClassStudent, ClassSubjectPlan,
    ClassTest, ClassTestScore, DormBuilding, DormCheck, DormCheckMark, DormResident, DormRoom, Expense, FeeChange,
    LessonSlot, ParentMessage, ParentReply, PrivateSchool, PupilAccount, QuarterGrade, ScheduleShift,
    SchoolAnnouncement, SchoolClass, SchoolMember, StudentFreeze, StudentStatus, TuitionPayment, User, utcnow,
)
from .timetable import ClassInput, Period, TeacherInput, build_timetable

DEMO_NAME = "Namunaviy maktab (demo)"
DEMO_REGION = "Toshkent shahri"
DEMO_DISTRICT = "Chilonzor tumani"
DEMO_FEE = 800_000
DEMO_PUPIL_PASSWORD = "demo2026"
TASHKENT = timedelta(hours=5)
# Soxta xodimlarning Telegram ID'lari shu sondan pastda (manfiy): haqiqiy foydalanuvchi bilan to'qnashmaydi
DEMO_TG_BASE = -7_000_000_000_000

# (ism, lavozim, fanlar, haftalik soat)
STAFF = [
    ("Rahimov Bahodir", "director", ["Tarix"], 12),
    ("Karimova Dilnoza", "deputy", ["Ona tili", "Adabiyot"], 24),
    ("Yusupova Malika", "accountant", [], None),
    ("Tursunov Jamshid", "commandant", [], None),
    ("Aliyev Sardor", None, ["Matematika"], 24),
    ("Nazarova Gulnoza", None, ["Ingliz tili"], 18),
    ("Qodirov Otabek", None, ["Fizika", "Informatika"], 18),
    ("Ergasheva Nilufar", None, ["Kimyo", "Biologiya"], 18),
    ("Xolmatova Zarina", None, ["Rus tili", "Geografiya"], 18),
    ("Mirzayev Akmal", None, ["Jismoniy tarbiya"], 12),
]

# Sinf: (nomi, sinf raqami, kurator, ID oralig'i boshi, fan -> haftalik soat)
CLASSES = [
    ("5-A", 5, "Karimova Dilnoza", 1001, {"Matematika": 5, "Ona tili": 4, "Adabiyot": 2, "Ingliz tili": 3,
                                          "Rus tili": 2, "Tarix": 2, "Biologiya": 2, "Geografiya": 1,
                                          "Informatika": 1, "Jismoniy tarbiya": 2}),
    ("7-B", 7, "Aliyev Sardor", 1041, {"Matematika": 5, "Ona tili": 3, "Adabiyot": 2, "Ingliz tili": 3,
                                       "Rus tili": 2, "Tarix": 2, "Fizika": 2, "Kimyo": 2, "Biologiya": 2,
                                       "Geografiya": 2, "Informatika": 1, "Jismoniy tarbiya": 2}),
    ("9-A", 9, "Nazarova Gulnoza", 1081, {"Matematika": 5, "Ona tili": 3, "Adabiyot": 2, "Ingliz tili": 3,
                                          "Rus tili": 2, "Tarix": 2, "Fizika": 3, "Kimyo": 2, "Biologiya": 2,
                                          "Geografiya": 1, "Informatika": 1, "Jismoniy tarbiya": 2}),
    ("11-A", 11, "Qodirov Otabek", 1121, {"Matematika": 5, "Ona tili": 2, "Adabiyot": 2, "Ingliz tili": 3,
                                          "Rus tili": 2, "Tarix": 3, "Fizika": 3, "Kimyo": 2, "Biologiya": 2,
                                          "Informatika": 2, "Jismoniy tarbiya": 2}),
]

BOY_NAMES = ["Azizbek", "Jasur", "Sardor", "Shohruh", "Bekzod", "Ozodbek", "Doniyor", "Javohir", "Islom",
             "Abdulloh", "Muhammadali", "Firdavs", "Sherzod", "Temur", "Ulug'bek", "Asadbek"]
GIRL_NAMES = ["Madina", "Sevara", "Dilnoza", "Zarina", "Mohinur", "Nilufar", "Shahzoda", "Gulnoza", "Malika",
              "Kamola", "Muslima", "Oysha", "Sabina", "Farangiz", "Robiya", "Hilola"]
SURNAMES = ["Karimov", "Aliyev", "Rahimov", "Yusupov", "Tursunov", "Ergashev", "Qodirov", "Saidov", "Nazarov",
            "Xolmatov", "Mirzayev", "Abdullayev", "Ismoilov", "Usmonov", "Sobirov", "Rasulov", "Hasanov",
            "Jo'rayev", "Normatov", "Toshpo'latov"]
MAHALLAS = ["Bunyodkor MFY", "Navro'z MFY", "Qatortol MFY", "Lutfiy MFY", "Do'mbirobod MFY"]

PERIODS = [("08:00", "08:45"), ("08:55", "09:40"), ("09:50", "10:35"), ("10:55", "11:40"),
           ("11:50", "12:35"), ("12:45", "13:30")]


def _month_key(day: date) -> str:
    return f"{day.year:04d}-{day.month:02d}"


def _months_between(first: date, last: date) -> list[str]:
    months, year, month = [], first.year, first.month
    while (year, month) <= (last.year, last.month):
        months.append(f"{year:04d}-{month:02d}")
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return months


def _at(day: date, hhmm: str) -> datetime:
    """Toshkent vaqtidagi kun va soat — bazadagi UTC vaqtga."""
    hour, minute = map(int, hhmm.split(":"))
    return datetime(day.year, day.month, day.day, hour, minute) - TASHKENT


def create_demo_school(db: Session, user: User, code: str, phone: str | None = None) -> tuple[PrivateSchool, SchoolMember]:
    """Namunaviy maktabni to'liq ma'lumot bilan yaratadi. Chaqiruvchi — maktab admini (egasi). Commit qilmaydi."""

    rng = random.Random(20261214)
    now = utcnow()
    today = (now + TASHKENT).date()

    school = PrivateSchool(kind="school", name=DEMO_NAME, region=DEMO_REGION, district=DEMO_DISTRICT,
                           code=code, owner_user_id=user.id, monthly_fee=DEMO_FEE,
                           fee_due_day=10, is_demo=True)
    db.add(school)
    db.flush()
    sid = school.id

    owner = SchoolMember(school_id=sid, user_id=user.id, role="owner", subjects="[]",
                         phone=phone or "+998901234567", birth_date=date(1988, 3, 21))
    db.add(owner)

    # ---- Xodimlar (soxta foydalanuvchilar, manfiy Telegram ID) ----
    staff: dict[str, User] = {}
    for index, (name, position, subjects, hours) in enumerate(STAFF):
        fake = User(tg_id=DEMO_TG_BASE - sid * 100 - index, full_name=name)
        db.add(fake)
        db.flush()
        staff[name] = fake
        db.add(SchoolMember(
            school_id=sid, user_id=fake.id, role="teacher", position=position,
            subjects=json.dumps(subjects, ensure_ascii=False),
            phone=f"+99890{rng.randint(1000000, 9999999)}", birth_date=date(rng.randint(1975, 1998), rng.randint(1, 12), rng.randint(1, 28)),
            weekly_hours=hours, work_days=json.dumps([0, 1, 2, 3, 4, 5]) if hours else None,
            digest_off=True, salary_mode="fixed" if hours else None,
            salary_value=(hours or 20) * 250_000, joined_at=now - timedelta(days=120),
        ))
    teacher_of = {subject: staff[name].id for name, _, subjects, _ in STAFF for subject in subjects}
    accountant = staff["Yusupova Malika"]

    # ---- Smena (qo'ng'iroq setkasi) ----
    shift = ScheduleShift(school_id=sid, name="1-smena", weekdays=json.dumps([0, 1, 2, 3, 4, 5]),
                          periods=json.dumps([{"start": start, "end": end} for start, end in PERIODS]))
    db.add(shift)
    db.flush()

    # ---- Sinflar va o'quvchilar ----
    classes: list[tuple[SchoolClass, list[ClassStudent], dict[str, int]]] = []
    used_names: set[str] = set()
    for class_name, grade, curator, code_start, plan in CLASSES:
        school_class = SchoolClass(
            school_id=sid, name=class_name, code_start=code_start, code_end=code_start + 39,
            teacher_user_id=user.id, curator_user_id=staff[curator].id, shift_id=shift.id,
            subjects=json.dumps(list(plan), ensure_ascii=False), created_at=now - timedelta(days=110),
        )
        db.add(school_class)
        db.flush()
        students = []
        for number in range(12):
            girl = number % 2 == 1
            while True:
                surname = rng.choice(SURNAMES) + ("a" if girl else "")
                full_name = f"{surname} {rng.choice(GIRL_NAMES if girl else BOY_NAMES)}"
                if full_name not in used_names:
                    used_names.add(full_name)
                    break
            age = grade + 6
            student = ClassStudent(
                class_id=school_class.id, full_name=full_name, student_code=code_start + number, grade=grade,
                birth_date=date(today.year - age, rng.randint(1, 12), rng.randint(1, 28)),
                region=DEMO_REGION, district=DEMO_DISTRICT, mahalla=rng.choice(MAHALLAS),
                address=f"{rng.randint(1, 30)}-kvartal, {rng.randint(1, 60)}-uy",
                phone=f"+99893{rng.randint(1000000, 9999999)}", added_by_user_id=staff[curator].id,
                created_at=now - timedelta(days=105),
            )
            db.add(student)
            students.append(student)
        db.flush()
        for subject, hours in plan.items():
            db.add(ClassSubjectPlan(school_id=sid, class_id=school_class.id, subject=subject, hours=hours,
                                    teacher_user_id=teacher_of.get(subject)))
        classes.append((school_class, students, plan))

    # Chegirma: ikki o'quvchiga (30% va 50%)
    classes[1][1][2].discount_percent = 30
    classes[2][1][5].discount_percent = 50

    # ---- Fan guruhi: ingliz tili B1 (o'quvchilar o'z sinfida qoladi) ----
    group = SchoolClass(school_id=sid, name="Ingliz tili — B1", subject="Ingliz tili", teacher_user_id=user.id,
                        curator_user_id=staff["Nazarova Gulnoza"].id, shift_id=shift.id,
                        subjects=json.dumps(["Ingliz tili"], ensure_ascii=False), created_at=now - timedelta(days=90))
    db.add(group)
    db.flush()
    group_students = []
    for source in classes[2][1][:5] + classes[3][1][:5]:
        copy = ClassStudent(class_id=group.id, full_name=source.full_name, source_student_id=source.id,
                            grade=source.grade, added_by_user_id=staff["Nazarova Gulnoza"].id)
        db.add(copy)
        group_students.append(copy)
    db.flush()

    # ---- Dars jadvali: «Tuzish»dagi avtomatik tuzuvchi bilan ----
    inputs = [ClassInput(id=sc.id, name=sc.name, weekdays=[0, 1, 2, 3, 4, 5],
                         periods=[Period(start, end) for start, end in PERIODS],
                         plan=[{"subject": subject, "hours": hours, "teacher_user_id": teacher_of.get(subject)}
                               for subject, hours in plan.items()])
              for sc, _, plan in classes]
    teachers = {member.id: TeacherInput(name=member.full_name, work_days={0, 1, 2, 3, 4, 5}) for member in staff.values()}
    result = build_timetable(inputs, teachers, [], seed=sid)
    slots: list[LessonSlot] = []
    for lesson in result["lessons"]:
        slot = LessonSlot(school_id=sid, class_id=lesson["class_id"], weekday=lesson["weekday"],
                          start_time=lesson["start_time"], end_time=lesson["end_time"], subject=lesson["subject"],
                          teacher_user_id=lesson["teacher_user_id"], period=lesson["period"],
                          room=f"{100 + lesson['class_id'] % 20}", created_by=user.id)
        db.add(slot)
        slots.append(slot)
    # Fan guruhining darslari: seshanba va payshanba 14:00
    for weekday in (1, 3):
        db.add(LessonSlot(school_id=sid, class_id=group.id, weekday=weekday, start_time="14:00", end_time="15:20",
                          subject="Ingliz tili", teacher_user_id=staff["Nazarova Gulnoza"].id, room="Lingafon",
                          created_by=user.id))

    # ---- Davomat: oxirgi 30 kun (bugungi o'tgan darslar ham; bittasi ataylab olinmagan) ----
    local_now = (now + TASHKENT).strftime("%H:%M")
    # «Xavf ostidagi» o'quvchilar — ko'p qoldiradi
    risky = {classes[1][1][3].id, classes[2][1][7].id, classes[3][1][0].id}
    by_class_day: dict[tuple[int, int], list[LessonSlot]] = {}
    for slot in slots:
        by_class_day.setdefault((slot.class_id, slot.weekday), []).append(slot)
    marks = []
    for back in range(30, -1, -1):
        day = today - timedelta(days=back)
        if day.weekday() > 5:
            continue
        for school_class, students, _ in classes:
            day_slots = sorted(by_class_day.get((school_class.id, day.weekday()), []), key=lambda item: item.start_time)
            # Kun bo'yi kelmaganlar (kasal, uzrsiz) — grafikda kunlik davomat o'zgarib tursin
            away = {student.id: ("excused" if rng.random() < 0.4 else "absent") for student in students
                    if rng.random() < (0.3 if student.id in risky else 0.05)}
            for position, slot in enumerate(day_slots):
                if back == 0 and (slot.end_time > local_now or (school_class is classes[0][0] and position == 0)):
                    continue  # bugun: hali tugamagan dars yoki ataylab olinmagan (eslatma ko'rinsin)
                attendance = Attendance(class_id=school_class.id, teacher_user_id=slot.teacher_user_id or user.id,
                                        subject=slot.subject, lesson_start=slot.start_time, lesson_end=slot.end_time,
                                        taken_at=_at(day, slot.start_time) + timedelta(minutes=rng.randint(2, 12)))
                db.add(attendance)
                db.flush()
                for student in students:
                    roll = rng.random()
                    if student.id in away:
                        status = away[student.id]
                    elif student.id in risky:
                        status = "absent" if roll < 0.1 else "late" if roll < 0.25 else "present"
                    else:
                        status = "absent" if roll < 0.02 else "late" if roll < 0.06 else "present"
                    marks.append(AttendanceMark(attendance_id=attendance.id, student_id=student.id,
                                                student_name=student.full_name, status=status))
    db.add_all(marks)

    # ---- Sinf test natijalari ----
    for school_class, students, _ in classes:
        for title, subject, back, max_score in (("Nazorat ishi №1", "Matematika", 40, 30),
                                                 ("Diktant", "Ona tili", 25, 20), ("Nazorat ishi №2", "Matematika", 6, 30)):
            test = ClassTest(class_id=school_class.id, teacher_user_id=teacher_of[subject], title=title, subject=subject,
                             taken_on=today - timedelta(days=back), max_score=max_score)
            db.add(test)
            db.flush()
            for student in students:
                weak = student.id in risky
                score = None if rng.random() < 0.06 else round(max_score * rng.uniform(0.25 if weak else 0.55, 0.6 if weak else 1.0))
                db.add(ClassTestScore(test_id=test.id, student_id=student.id, student_name=student.full_name, score=score))

    # ---- Online topshiriqlar (7-B): vazifa, so'zlar, matn + savollar ----
    seven, seven_students, _ = classes[1]
    math_teacher = teacher_of["Matematika"]
    homework = [
        Assignment(school_id=sid, class_id=seven.id, teacher_user_id=math_teacher, subject="Matematika", kind="task",
                   title="Kasrlarni qo'shish", body="Darslikdagi 112–115-misollarni yeching va javobini yozing.",
                   max_score=5, due_on=today - timedelta(days=9), created_at=now - timedelta(days=12)),
        Assignment(school_id=sid, class_id=seven.id, teacher_user_id=teacher_of["Ingliz tili"], subject="Ingliz tili",
                   kind="vocab", title="Unit 5: School words", max_score=5, due_on=today - timedelta(days=4),
                   content=json.dumps({"words": [{"word": "pencil", "translation": "qalam"},
                                                 {"word": "desk", "translation": "parta"},
                                                 {"word": "teacher", "translation": "o'qituvchi"},
                                                 {"word": "lesson", "translation": "dars"},
                                                 {"word": "homework", "translation": "uy vazifasi"}]}, ensure_ascii=False),
                   created_at=now - timedelta(days=7)),
        Assignment(school_id=sid, class_id=seven.id, teacher_user_id=teacher_of["Biologiya"], subject="Biologiya",
                   kind="reading", title="Hujayra tuzilishi",
                   body="Hujayra — tirik organizmning eng kichik tuzilish birligi. Uning markazida yadro joylashgan, "
                        "yadroda irsiy axborot saqlanadi. O'simlik hujayrasida xloroplastlar bo'lib, ular fotosintezni amalga oshiradi.",
                   max_score=3, due_on=today + timedelta(days=3), created_at=now - timedelta(days=2),
                   content=json.dumps({"questions": [
                       {"text": "Irsiy axborot qayerda saqlanadi?", "options": ["Yadroda", "Qobiqda", "Vakuolada"], "answer": 0},
                       {"text": "Fotosintezni nima amalga oshiradi?", "options": ["Mitoxondriya", "Xloroplast", "Ribosoma"], "answer": 1},
                       {"text": "Tirik organizmning eng kichik tuzilish birligi?", "accept": ["hujayra"]}]}, ensure_ascii=False)),
        Assignment(school_id=sid, class_id=seven.id, teacher_user_id=math_teacher, subject="Matematika", kind="task",
                   title="Tenglamalar", body="5 ta tenglama tuzing va yeching.", max_score=5,
                   due_on=today + timedelta(days=5), created_at=now - timedelta(hours=20)),
    ]
    db.add_all(homework)
    db.flush()
    for index, student in enumerate(seven_students):
        lazy = student.id in risky or index in (7, 10)
        if not lazy:  # 1) vazifa: ko'pchilik topshirgan, ba'zilari baholanmagan
            graded = index % 4 != 0
            db.add(AssignmentSubmission(assignment_id=homework[0].id, student_id=student.id, answer_text="1) 5/6  2) 1 1/4  3) 7/12  4) 2",
                                        score=float(rng.randint(3, 5)) if graded else None,
                                        teacher_comment="Barakalla!" if graded and index % 3 == 0 else "",
                                        submitted_at=now - timedelta(days=rng.randint(9, 11)),
                                        graded_at=now - timedelta(days=8) if graded else None))
        if not lazy or index == 7:  # 2) so'zlar: avtomatik ball
            right = rng.randint(3, 5)
            db.add(AssignmentSubmission(assignment_id=homework[1].id, student_id=student.id, score=float(right),
                                        answers=json.dumps(["qalam", "parta", "o'qituvchi", "dars", "uy vazifasi"][:right]
                                                           + ["?"] * (5 - right), ensure_ascii=False),
                                        tries=rng.randint(1, 2), submitted_at=now - timedelta(days=rng.randint(4, 6))))
        if index < 6:  # 3) matn: muddat hali bor, yarmi topshirgan
            right = rng.randint(2, 3)
            db.add(AssignmentSubmission(assignment_id=homework[2].id, student_id=student.id, score=float(right),
                                        answers=json.dumps([0, 1 if right == 3 else 2, "hujayra"]),
                                        submitted_at=now - timedelta(hours=rng.randint(2, 40))))

    # ---- Chorak baholari (7-B, matematika, 1-chorak) ----
    for student in seven_students:
        suggested = 3 if student.id in risky else rng.choice([4, 4, 5, 5, 3])
        db.add(QuarterGrade(class_id=seven.id, student_id=student.id, subject="Matematika", year=2026, quarter=1,
                            grade=suggested, suggested=suggested, confirmed_by=math_teacher,
                            confirmed_at=datetime(2026, 11, 2, 6, 0)))

    # ---- O'qish to'lovlari: sentyabrdan shu oygacha ----
    db.add(FeeChange(school_id=sid, monthly_fee=DEMO_FEE, from_month="0000-00", created_by=user.id))
    months = _months_between(date(2026, 9, 1), today)
    receipt = 0
    frozen = classes[0][1][4]
    db.add(StudentFreeze(student_id=frozen.id, from_month="2026-11", to_month="2026-11",
                         reason="Oila bilan safarda", created_by=accountant.id))
    for class_index, (school_class, students, _) in enumerate(classes):
        for index, student in enumerate(students):
            owed = DEMO_FEE * (100 - student.discount_percent) // 100
            # Qarzdorlar: har sinfda 2–3 kishi oxirgi oy(lar)ni to'lamagan, bittasi qisman to'lagan
            skip_last = 2 if index == 3 else 1 if index in (6, 9) else 0
            for month_index, month in enumerate(months):
                if student is frozen and month == "2026-11":
                    continue
                if month_index >= len(months) - skip_last:
                    continue
                amount = owed // 2 if (index == 11 and month == months[-1]) else owed
                year, mon = map(int, month.split("-"))
                paid_on = min(date(year, mon, rng.randint(3, 12)), today)
                receipt += 1
                db.add(TuitionPayment(school_id=sid, class_id=school_class.id, student_id=student.id,
                                      student_name=student.full_name, month=month, amount=amount,
                                      method=rng.choice(["cash", "cash", "card", "transfer"]), paid_on=paid_on,
                                      receipt_no=receipt, created_by=accountant.id,
                                      created_at=_at(paid_on, "10:00")))
    db.add(AuditLog(school_id=sid, user_id=accountant.id, action="freeze",
                    summary=f"{frozen.full_name}: 2026-11 oyi muzlatildi (oila bilan safarda)"))
    db.add(AuditLog(school_id=sid, user_id=user.id, action="fee", summary=f"Oylik to'lov: {DEMO_FEE:,} so'm".replace(",", " ")))

    # ---- Xarajatlar ----
    for month in months:
        year, mon = map(int, month.split("-"))
        for category, amount, note, day_no in (("rent", 6_000_000, "Bino ijarasi", 1), ("utilities", 1_200_000, "Svet, gaz, suv", 15),
                                               ("salary", 38_000_000, "O'qituvchilar ish haqi", 25),
                                               ("supplies", rng.randint(3, 9) * 100_000, "Kanselyariya, bo'r, qog'oz", 8)):
            spent = date(year, mon, day_no)
            if spent <= today:
                db.add(Expense(school_id=sid, category=category, amount=amount, spent_on=spent, note=note,
                               created_by=accountant.id))

    # ---- Yotoqxona ----
    building = DormBuilding(school_id=sid, name="A bino")
    db.add(building)
    db.flush()
    warden = staff["Mirzayev Akmal"]
    rooms = []
    for name, floor in (("101", 1), ("102", 1), ("201", 2)):
        room = DormRoom(school_id=sid, name=name, building_id=building.id, floor=floor, capacity=4,
                        warden_user_id=warden.id)
        db.add(room)
        rooms.append(room)
    db.flush()
    residents = classes[3][1][:4] + classes[2][1][:3] + classes[3][1][4:6]
    room_of: dict[int, list[ClassStudent]] = {}
    for index, student in enumerate(residents):
        room = rooms[index // 4 if index < 8 else 2]
        db.add(DormResident(school_id=sid, room_id=room.id, student_id=student.id, placed_at=now - timedelta(days=100)))
        room_of.setdefault(room.id, []).append(student)
    yesterday = today - timedelta(days=1)
    for room in rooms:
        check = DormCheck(school_id=sid, room_id=room.id, check_date=yesterday, taken_by=warden.id,
                          taken_at=_at(yesterday, "21:30"))
        for index, student in enumerate(room_of.get(room.id, [])):
            status = "sick" if (room is rooms[0] and index == 1) else "excused" if (room is rooms[1] and index == 0) else "present"
            check.marks.append(DormCheckMark(student_id=student.id, student_name=student.full_name, status=status))
        db.add(check)

    # ---- O'quvchi holati: biri kasal (ertagacha) ----
    db.add(StudentStatus(school_id=sid, student_id=classes[0][1][2].id, status="sick", note="Shamollagan, ota-onasi xabar berdi",
                         until=today + timedelta(days=1), set_by=staff["Karimova Dilnoza"].id))

    # ---- Sinfdan chiqarilgan o'quvchi («Biriktirilmaganlar») ----
    left = ClassStudent(class_id=classes[0][0].id, full_name="Ibragimov Sanjar", grade=5, student_code=1013,
                        added_by_user_id=staff["Karimova Dilnoza"].id, created_at=now - timedelta(days=100),
                        removed_at=now - timedelta(days=3), removed_reason="Boshqa tumanga ko'chib ketdi",
                        removed_by_user_id=staff["Karimova Dilnoza"].id)
    db.add(left)
    db.add(AuditLog(school_id=sid, user_id=staff["Karimova Dilnoza"].id, action="student_remove",
                    summary="Ibragimov Sanjar 5-A sinfidan chiqarildi: Boshqa tumanga ko'chib ketdi"))

    # ---- E'lonlar ----
    db.add(SchoolAnnouncement(school_id=sid, author_user_id=user.id, title="Ota-onalar majlisi",
                              body="19-dekabr, shanba kuni soat 10:00 da maktab majlislar zalida umumiy ota-onalar majlisi bo'ladi.",
                              created_at=now - timedelta(days=1)))
    db.add(SchoolAnnouncement(school_id=sid, class_id=seven.id, author_user_id=math_teacher, title="Ertaga nazorat ishi",
                              body="Matematikadan 2-chorak nazorat ishi. Kasrlar va tenglamalarni takrorlang.",
                              created_at=now - timedelta(hours=5)))

    # ---- Ota-onaga xabar va javob ----
    debtor = classes[1][1][3]
    message = ParentMessage(school_id=sid, student_id=debtor.id, sender_user_id=accountant.id,
                            text=f"Assalomu alaykum! {debtor.full_name}ning noyabr va dekabr oylari uchun to'lovi qolgan.",
                            created_at=now - timedelta(days=2))
    db.add(message)
    db.flush()
    db.add(ParentReply(message_id=message.id, tg_id=DEMO_TG_BASE - sid * 100 - 99, from_name="Ota-onasi",
                       text="Va alaykum assalom. Shu hafta ichida to'laymiz, rahmat.", created_at=now - timedelta(days=1)))

    # ---- O'quvchi kabineti: 7-B dagi birinchi o'quvchining logini ----
    pupil = seven_students[0]
    db.add(PupilAccount(school_id=sid, student_id=pupil.id, login=str(pupil.student_code),
                        initial_password=DEMO_PUPIL_PASSWORD, must_change=False))

    db.flush()
    return school, owner


def demo_pupil_login(db: Session, school: PrivateSchool) -> dict | None:
    """Namunaviy maktabdagi o'quvchi kabinetiga kirish uchun login va parol (qo'llanmada ko'rsatiladi)."""
    row = db.execute(
        select(PupilAccount, ClassStudent, SchoolClass)
        .join(ClassStudent, ClassStudent.id == PupilAccount.student_id)
        .join(SchoolClass, SchoolClass.id == ClassStudent.class_id)
        .where(PupilAccount.school_id == school.id, PupilAccount.initial_password == DEMO_PUPIL_PASSWORD)
        .limit(1)
    ).first()
    if not row:
        return None
    account, student, school_class = row
    return {"login": account.login, "password": DEMO_PUPIL_PASSWORD, "name": student.full_name, "class_name": school_class.name}
