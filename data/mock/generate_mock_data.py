"""生成 HR Copilot 的 2026 年度合成快照。运行 python data/mock/generate_mock_data.py。"""
from collections import Counter
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
from random import Random


ROOT = Path(__file__).resolve().parent
RANDOM_SEED = 20261201
AS_OF = date(2026, 12, 1)
YEAR_END = date(2026, 12, 31)
CITIES = ["北京", "上海", "深圳"]
LEVELS = [f"P{i}" for i in range(3, 10)] + [f"M{i}" for i in range(1, 5)]
DIRECT = ("全职正式", "试用期")
EXTERNAL = ("实习", "劳务派遣", "外包")
RATINGS = "ABCDN"
STANDARD, FLEX, IRREGULAR = "标准工时制", "研发弹性工时", "不定时工作制"
DEPARTMENTS = [
    ("基础研发部", "研发"), ("应用研发部", "研发"), ("产品规划部", "产品"),
    ("增长运营部", "运营"), ("客户运营部", "运营"), ("人力资源部", "职能"),
    ("财务与法务部", "职能"),
]
# 姓名、城市、部门序号、用工、职级、工时、入职/到岗日、连续资格、累计工龄、月薪、评级、演示用途
PERSONAS = [
    ("林晓", "北京", 3, "试用期", "P4", STANDARD, "2026-09-01", True, 1.5, 12000, "N", "试用期跨单位连续工作已满12个月，演示入职当年年假折算。"),
    ("周凯", "深圳", 2, "全职正式", "P6", FLEX, "2024-06-01", True, 6.0, 24000, "B", "已有4个病假工作日，再请2天跨入第6日，对照深圳病假工资双底线。"),
    ("陈静", "上海", 3, "全职正式", "P8", STANDARD, "2020-12-01", True, 12.0, 38000, "A", "上海司龄6年医疗期8个月、旧病假阶梯标黄及资深档差旅。"),
    ("吴迪", "北京", 1, "全职正式", "M2", IRREGULAR, "2021-12-01", True, 10.0, 45000, "B", "全国医疗期整周年(10,5)为9个月、北京不定时工时及薪酬条款职责授权核验。"),
    ("赵明", "深圳", 2, "实习", None, None, "2026-07-01", False, 0.0, None, None, "在校实习到岗日期与劳动工龄分别记录。"),
    ("孙丽", "上海", 5, "劳务派遣", None, STANDARD, "2025-03-01", True, 4.0, None, None, "派遣考勤与年休假由两单位协调。"),
    ("钱磊", "北京", 1, "外包", None, None, "2026-01-15", True, 5.0, None, None, "外包由服务商管理休假与排班。"),
]
FIELDS = ("name", "city", "dept_id", "employment_type", "level", "work_schedule",
          "hire_date", "continuous_work_12m", "total_work_years", "monthly_base_salary",
          "last_performance_rating", "demo_purpose")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def tenure(start):
    """本快照按整周年及距下一周年的日期比例计算工龄（生成日期避开闰日）。"""
    years = AS_OF.year - start.year - ((AS_OF.month, AS_OF.day) < (start.month, start.day))
    anniversary = start.replace(year=start.year + years)
    following = anniversary.replace(year=anniversary.year + 1)
    return years + (AS_OF - anniversary).days / (following - anniversary).days


def departments():
    return [dict(dept_id=f"D{i:02}", dept_name=name, job_family=family, cities=CITIES)
            for i, (name, family) in enumerate(DEPARTMENTS, 1)]


def employee(number, values):
    row = dict(zip(FIELDS, values, strict=True))
    dept = row["dept_id"]
    row.update(dept_id=f"D{dept:02}", job_family=DEPARTMENTS[dept-1][1],
               is_demo_persona=number <= 7)
    return dict(emp_id=f"EMP-{number:04}", **row)


def make_employees(rng):
    people = [employee(i, values) for i, values in enumerate(PERSONAS, 1)]
    kinds = ["全职正式"] * 65 + ["试用期"] * 10 + ["实习"] * 7 + ["劳务派遣"] * 5 + ["外包"] * 6
    rng.shuffle(kinds)
    names = [a+b for a in "梁许郑何唐韩曹郭胡邓马叶" for b in
             ("子安", "嘉宁", "清和", "思远", "明舒", "言初", "书恒", "若岚", "景澄", "星予")]
    rng.shuffle(names)
    formal = 0
    for number, kind in enumerate(kinds, 8):
        city, dept = rng.choice(CITIES), rng.randint(1, len(DEPARTMENTS))
        level = salary = rating = None
        schedule = STANDARD if kind == "劳务派遣" else None
        if kind in DIRECT:
            if kind == "全职正式":
                # 分层抽样先覆盖两城四档管理岗、七档专业岗及五种绩效。
                formal += 1
                if formal <= 8:
                    city = ["上海", "深圳"][(formal-1)//4]
                    level = f"M{(formal-1)%4+1}"
                elif formal <= 15:
                    level = f"P{formal-6}"
                else:
                    level = rng.choice(LEVELS)
                recent = formal == 16 or (formal > 16 and rng.random() < 0.12)
            else:
                level = rng.choice(LEVELS[:5])
                recent = True
            schedule = STANDARD
            if level.startswith("M") and (formal <= 8 or rng.random() < 0.55):
                schedule = IRREGULAR
            elif DEPARTMENTS[dept-1][1] == "研发" and rng.random() < 0.6:
                schedule = FLEX
            if recent:
                start = AS_OF - timedelta(days=rng.randint(10, 80))
                graduate = kind == "试用期" and level in ("P3","P4") and rng.random() < 0.6
                if kind == "全职正式" and formal == 16:
                    graduate, level, schedule = True, "P3", STANDARD
                continuous = not graduate
                years = round(tenure(start) + (0.01 if graduate else rng.randint(2, 9)+0.5), 2)
                rating = "N"
            else:
                start = date(rng.randint(2015, 2025), rng.randint(1,12), rng.randint(1,28))
                continuous = True
                years = round(tenure(start) + rng.randint(1,12) + 0.1, 2)
                if formal == 1:
                    years = 23.0
                rating = "ABCD"[(formal-1)%4] if formal <= 4 else rng.choice("ABBCCCD")
            salary = ((int(level[1:])*3000 if level[0]=="P" else 22000+int(level[1:])*5200)
                      + rng.randint(0,25)*100)
        else:
            start = date(2026 if kind == "实习" else rng.randint(2022,2026),
                         rng.randint(1,11), rng.randint(1,28))
            continuous = kind != "实习"
            years = round(tenure(start) + rng.randint(2,8), 2) if continuous else 0.0
        people.append(employee(number, (names.pop(), city, dept, kind, level, schedule,
                                       start.isoformat(), continuous, years, salary, rating, None)))
    return people


def entitlement(e):
    kind = e["employment_type"]
    if kind not in DIRECT:
        note = {"实习":"按实习协议办理。", "劳务派遣":"由派遣单位与用工单位依法协调。",
                "外包":"由服务商安排。"}[kind]
        return False, 0, "不计入本公司年假余额。" + note
    if not e["continuous_work_12m"]:
        return False, 0, "尚未连续工作满12个月。"
    years = e["total_work_years"]
    tier = 15 if years >= 20 else 10 if years >= 10 else 5
    start = date.fromisoformat(e["hire_date"])
    if start.year == AS_OF.year:
        days = (YEAR_END-start).days + 1
        quota = days*tier//365
        return True, quota, f"{start}入职折算floor({days}/365×{tier})={quota}天。"
    return True, tier, f"累计工龄{years:g}年，对应全年{tier}天。"


def make_balances(people, rng):
    balances = []
    for e in people:
        eligible, quota, note = entitlement(e)
        direct = e["employment_type"] in DIRECT
        start = date.fromisoformat(e["hire_date"])
        used = rng.randint(0, quota*2)/2
        sick = rng.randint(0, 8) if direct else None
        if e["is_demo_persona"]:
            i = int(e["emp_id"][-4:])-1
            used = [0,2,4,3,0,0,0][i]
            sick = [0,4,2,1,None,None,None][i]
        parent = rng.randint(0, 1 if start.year == 2026 and start.month >= 7 else 2) if direct else None
        travel = rng.randint(0,2) if direct and tenure(start)>=1 else 0 if direct else None
        balances.append(dict(emp_id=e["emp_id"], year=2026, as_of_date=AS_OF.isoformat(),
                             annual_leave=dict(eligible=eligible, entitlement_days=quota,
                                               used_days=used, remaining_days=quota-used, calc_note=note),
                             sick_leave_used_days=sick, parent_meeting_used_count=parent,
                             home_visit_travel_used_days=travel))
    return balances


def validate(org, people, balances):
    roster = {d["dept_id"]: d for d in org}
    require(6 <= len(org) <= 8 and len(roster)==len(org), "部门主键或数量错误")
    ids = [f"EMP-{i:04}" for i in range(1,101)]
    require([e["emp_id"] for e in people]==ids==[b["emp_id"] for b in balances], "员工与余额主键不匹配")
    require(len({e["name"] for e in people}) == 100, "合成姓名重复")
    floors = json.loads((ROOT.parent/"laws/rules/regional_benchmarks.json").read_bytes())
    minimum = {r["jurisdiction"]:r["amount"] for r in floors["benchmarks"]
               if r["metric"]=="monthly_minimum_wage" and r["effective_date"]<=AS_OF.isoformat()}
    require(set(minimum)==set(CITIES), "最低工资基准缺失")
    for i,(e,b) in enumerate(zip(people, balances),1):
        eid, kind = e["emp_id"], e["employment_type"]
        direct = kind in DIRECT
        require(kind in DIRECT+EXTERNAL and e["city"] in CITIES, eid)
        dept = roster[e["dept_id"]]
        require(e["job_family"]==dept["job_family"] and e["city"] in dept["cities"], eid)
        start = date.fromisoformat(e["hire_date"])
        require(start<=AS_OF and e["total_work_years"] >= (tenure(start) if direct else 0), eid+" 工龄")
        require(type(e["continuous_work_12m"]) is bool, eid)
        if e["continuous_work_12m"]:
            require(e["total_work_years"]>=1, eid)
        if direct and tenure(start)>=1:
            require(e["continuous_work_12m"], eid)
        require(e["is_demo_persona"] is (i<=7) and bool(e["demo_purpose"])==(i<=7), eid)
        if i<=7:
            require(e==employee(i,PERSONAS[i-1]), eid+" 预设员工字段不符")
        if direct:
            require(e["level"] in LEVELS and e["monthly_base_salary"]>=minimum[e["city"]], eid)
            require(e["last_performance_rating"] in list(RATINGS), eid)
            if kind=="试用期" or (AS_OF-max(date(2026,1,1),start)).days+1<90:
                require(e["last_performance_rating"]=="N", eid)
            require(e["work_schedule"] in (STANDARD,FLEX,IRREGULAR), eid)
        else:
            require(all(e[k] is None for k in ("level","monthly_base_salary","last_performance_rating")), eid)
        if e["work_schedule"]==IRREGULAR:
            require(direct and e["level"].startswith("M"), eid)
        if e["work_schedule"]==FLEX:
            require(direct and e["job_family"]=="研发", eid)
        require(b["year"]==2026 and b["as_of_date"]==AS_OF.isoformat(), eid)
        annual = b["annual_leave"]
        eligible = direct and e["continuous_work_12m"]
        expected = 0
        if eligible:
            expected = 5*(1+int(e["total_work_years"]>=10)+int(e["total_work_years"]>=20))
            if start.year==2026:
                expected = expected*(366-start.timetuple().tm_yday)//365
        used = annual["used_days"]
        require(annual["eligible"] is eligible and annual["entitlement_days"]==expected and
                0<=used<=expected and used*2==int(used*2) and annual["remaining_days"]==expected-used, eid+" 年假")
        sick,parent,travel = (b[k] for k in ("sick_leave_used_days","parent_meeting_used_count","home_visit_travel_used_days"))
        if direct:
            require(sick>=0 and parent in (0,1,2) and travel in (0,1,2) and (tenure(start)>=1 or travel==0), eid)
        else:
            require((sick,parent,travel)==(None,None,None), eid)
    rest = people[7:]
    for k,target in [("city",CITIES),("level",LEVELS),("employment_type",DIRECT+EXTERNAL),
                     ("job_family",("研发","产品","运营","职能")),("last_performance_rating",RATINGS)]:
        require({e[k] for e in rest if e[k] is not None}==set(target), k+" 覆盖不足")
    for city in ("上海","深圳"):
        require({e["level"] for e in rest if e["city"]==city and e["work_schedule"]==IRREGULAR}
                ==set(LEVELS[-4:]), city+" 不定时工时覆盖不足")
    require(any(e["total_work_years"]>=20 and b["annual_leave"]["entitlement_days"]==15
                for e,b in zip(rest,balances[7:])), "缺15天档")
    require(any(e["employment_type"] in DIRECT and not e["continuous_work_12m"] for e in rest), "缺应届样本")
    require([b["annual_leave"]["entitlement_days"] for b in balances[:7]]==[1,5,10,10,0,0,0]
            and balances[1]["sick_leave_used_days"]==4, "预设余额错误")
    counts=Counter(e["employment_type"] for e in people)
    denominator=sum(counts[k] for k in DIRECT+("劳务派遣",))
    require(counts["劳务派遣"]*10<=denominator,"派遣比例超过10%")
    print(f"通过：{len(people)}人，7名预设，派遣 {counts['劳务派遣']}/{denominator}。")


def main():
    rng=Random(RANDOM_SEED)
    org=departments()
    people=make_employees(rng)
    balances=make_balances(people,rng)
    validate(org,people,balances)
    meta=dict(is_synthetic=True,as_of_date=AS_OF.isoformat(),random_seed=RANDOM_SEED)
    notes={
        "org":"芒果科技合成演示组织；cities 为部门可设岗城市。",
        "employees":"直接聘用按入职日计算本公司司龄；其他人员的 hire_date 为到岗日，本公司劳动关系司龄为0。累计工作年限按可认定劳动经历记录。研发弹性视为已书面确认，不定时岗位视为已获适用地有效批准。职级本身不授予机密数据访问权限。",
        "leave_balances":"余额仅为本公司直接聘用劳动关系台账。入职折算含首尾日，以年末为止；完整年度按基准日已核定工龄档记账。合成样本未设年假排除情形、跨年结转或额外福利年假。家长会次数按现行主条款跨学期累计。",
    }
    for stem,key,rows in [("org","departments",org),("employees","employees",people),
                          ("leave_balances","leave_balances",balances)]:
        payload={**meta,"data_note":notes[stem],key:rows}
        raw=(json.dumps(payload,ensure_ascii=False,indent=2)+"\n").encode("utf-8")
        path=ROOT/(stem+".json")
        path.write_bytes(raw)
        require(json.loads(path.read_bytes())==payload, stem+" 写入验证失败")
        print(path.name,sha256(raw).hexdigest())


if __name__=="__main__":
    main()

