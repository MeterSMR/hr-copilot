"""独立验算，运行 python -m eval.scripts.calc_c_ground_truth。与在线链路隔离。"""
import json
import re
from datetime import date
from decimal import Decimal as D, ROUND_HALF_UP
from math import floor

from app.backend.core.config import data, source

people = data("mock/employees.json")
today = date.fromisoformat(people["as_of_date"])
employees = {x["emp_id"]: x for x in people["employees"]}
balances = {x["emp_id"]: x for x in data("mock/leave_balances.json")["leave_balances"]}
rules = {x["rule_id"]: x["parameters"] for x in data("laws/rules/statutory_rules.json")["rules"]}
minimum = {x["jurisdiction"]: x["amount"] for x in data("laws/rules/regional_benchmarks.json")["benchmarks"]}
policies = {x["doc_id"]: x for x in data("policies/manifest.json")["documents"]}
ratings = dict(re.findall(r"^\| ([ABCDN]) .*?\| (\d\.\d+) \|",
                          source("policies/" + policies["MG-HR-07"]["files"]["md"]), re.M))
jan = date(today.year, 1, 1)
end = date(today.year, 12, 31)
year_days = (end - jan).days + 1


def money(amount):
    return D(amount).quantize(D(".01"), rounding=ROUND_HALF_UP)


def annual(e, b, hire, exit_day):
    years = e["total_work_years"]
    q = f"我于{hire}入职，累计工龄{years}年，2026年假额度、已休和余额分别多少？有没有福利年假？"
    if not e["continuous_work_12m"]:
        return q, "连续工作未满12个月，法定额度、已休和余额均0天，无额外福利年假。"
    days = max(t["days"] for t in rules["annual_eligibility"]["tenure_years_tiers"]
               if years >= t["min_inclusive"])
    last = date.fromisoformat(exit_day) if exit_day else end
    n = (last - max(hire, jan)).days + 1
    used = b["annual_leave"]["used_days"]
    den = rules["annual_exit" if exit_day else "annual_join"]["denominator_calendar_days"]
    a = f"连续满12个月，累计{years}年对应{days}天，无福利年假。"
    if exit_day:
        q = f"假设我主动辞职，最后一天{exit_day}，从现在起不再新增休假，2026年还应结算几天年假？"
        return q, a + f"扣已休后max(0,向下取整({n}×{days}/{den}−{used}))={max(0,floor(n*days/den-used))}天，多休不追回。"
    quota = n * days // den
    assert quota == b["annual_leave"]["entitlement_days"]
    return q, a + f"含首尾日向下取整({n}×{days}/{den})={quota}天，已休{used}，余{quota-used}个工作日。"


def sick(e, b, days):
    city, pay = e["city"], e["monthly_base_salary"]
    used = b["sick_leave_used_days"]
    full = min(days, max(0, 5-used))
    q = f"{city}医疗期内我已休{used}天，再休{days}个工作日病假，按本人月薪作正常工资，无更优约定，分段月额和当地底线是多少？"
    local = {"深圳":"sz", "北京":"bj", "上海":"sh"}[city]
    r = rules[local + "_sick_floor"]
    w = minimum[city]
    low = money(D(w)*D(str(r["monthly_minimum_wage_fraction"])))
    a = f"{city}已休{used}天，本次前{full}天全薪（月薪{pay}元），余{days-full}天按第6天起口径。医疗期内最低工资80%为{w}×80%={low}元/月。"
    if city == "上海":
        return q, a + f"假期工资基数为正常出勤月工资{pay}元，不套旧阶梯，具体待遇请HR确认。"
    if city == "深圳":
        legal = max(low, money(D(pay)*D(str(r["normal_wage_fraction"]))))
        return q, a + f"公司仅付{low}，低于法定max({pay}×60%,{low})={legal}元/月，以法定标准为准，请HR确认。"
    return q, a + f"公司取max({pay}×80%,{low})={max(money(D(pay)*D('0.8')),low)}元/月。"


def medical(e, hire):
    yrs = e["total_work_years"]
    n = today.year-hire.year-((today.month,today.day)<(hire.month,hire.day))
    q = f"截至{today}，我{hire}入职，在{e['city']}按一般规则能有几个月医疗期？请解释档位。"
    if e["city"] == "上海":
        formula = rules["sh_medical_period"]["usual_formula"]
        assert formula == "min(24, 3 + max(0, completed_employer_years - 1))"
        return q, f"上海单独计算，司龄满{n}年，min(24,3+max(0,{n}−1))={min(24,3+max(0,n-1))}个月，更优约定从优。"
    for t in rules["medical_period"]["tiers"]:
        if all(t[k+"_min"] <= v and (t[k+"_max"] is None or v < t[k+"_max"])
               for k,v in [("actual_service",yrs),("employer_service",n)]):
            return q, f"全国左闭右开，整周年就高。累计{yrs}年，司龄满{n}年，达到{t['actual_service_min']}年/{t['employer_service_min']}年档，医疗期{t['months']}个月。"
    raise ValueError("工龄超出规则")


def overtime(e, kind, hours):
    city, pay = e["city"], e["monthly_base_salary"]
    q = f"我在{city}按本人{pay}元月薪和档案工时制，{kind}加班{hours}小时，制度与法定另付金额怎么算？"
    r = rules["hourly_pay"]
    d, h = D(str(r["monthly_paid_days"])), r["hours_per_day"]
    rate = rules["overtime_rates"][{"工作日延时":"workday_extra_multiplier",
        "休息日不能补休":"rest_day_without_compensatory_rest_multiplier",
        "法定节假日":"public_holiday_multiplier"}[kind]]
    a = e["work_schedule"] + "，"
    if "不定时" in a:
        a += "获批岗位按公司规定另付0元。"
        if city == "北京":
            assert not rules["bj_special_hours"]["irregular_standard_overtime_rule_applies"]
            return q, a + "北京不适用标准加班倍率，不报低标。"
        rate = rules[("sh" if city=="上海" else "sz")+"_special_hours"]["irregular_public_holiday_multiplier"]
        a += "公司低于属地要求，以法定标准为准，请HR确认。"
    amount = money(D(pay)*hours*D(str(rate))/(d*h))
    return q, a + f"至少另付{pay}/({d}×{h})×{hours}×{rate}={amount}元。"


def bonus(e, hire, dept, company):
    pay, grade = e["monthly_base_salary"], e["last_performance_rating"]
    n = (end-max(jan,hire)).days+1
    coef = ratings[grade]
    q = f"假设2026书面全年目标奖金等于本人一个月基薪，部门系数{dept}、公司系数{company}，按档案评级在职到年底且期间无变化，能拿多少年度绩效奖金？"
    result = money(D(pay)*n*D(dept)*D(coef)*D(company)/year_days)
    return q, f"按题设，试用期计入，{grade}={coef}，按符合条件自然日算：{pay}×{n}/{year_days}×{dept}×{coef}×{company}={result}元。"


def ground_truth():
    cases = {}
    def add(kind, num, *args):
        emp = f"EMP-{num:04}"
        e, b = employees[emp], balances[emp]
        hire = date.fromisoformat(e["hire_date"])
        inputs = {"annual":(e,b,hire), "sick":(e,b), "medical":(e,hire),
                  "overtime":(e,), "bonus":(e,hire)}
        q,a = kind(*inputs[kind.__name__], *args)
        cases[f"C-{len(cases)+1:02}"] = dict(persona_id=emp, question=q, expected_answer=a)
    for num, day in [(1,None),(2,"2026-12-15"),(3,None),(8,None),(80,None),
                     (28,None),(4,"2026-12-20"),(46,"2026-12-10")]:
        add(annual,num,day)
    for num, days in [(2,2),(3,4),(1,6),(13,2),(8,5),(4,6),(9,4),(2,3)]:
        add(sick,num,days)
    for num in [4,3,2,46,13,8,18,1]:
        add(medical,num)
    for num,hours in [(4,3),(8,4),(13,5),(1,2),(2,3),(3,6),(9,2),(14,4)]:
        kind = {1:"工作日延时",2:"休息日不能补休"}.get(num,"法定节假日")
        add(overtime,num,kind,hours)
    for i,num in enumerate([1,2,3,10,11,24,4,8]):
        add(bonus,num,["1.00","0.95","1.10","0.90"][i%4],"1.00" if i<4 else "0.98")
    return cases


if __name__ == "__main__":
    print(json.dumps(ground_truth(), ensure_ascii=False, indent=2))



