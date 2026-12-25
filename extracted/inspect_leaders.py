import marshal
import types
import dis

path = r"C:\PokerFix\extracted\poker_pc.pyc"
root = marshal.loads(open(path, "rb").read())

wanted = {
    "LeaderViewOverlay",
    "LeadersDialog",
    "_enter_leader_view",
    "_exit_leader_view",
    "_check_leaderboard",
    "_get_leaders",
    "_save_leaders",
}

def walk(code):
    for item in code.co_consts:
        if isinstance(item, types.CodeType):
            if item.co_name in wanted:
                print("\n" + "=" * 70)
                print(item.co_name, "строка", item.co_firstlineno)
                dis.dis(item)
            walk(item)

walk(root)

print("\n=== VALID_VALUES ===")
for i, item in enumerate(root.co_consts):
    if item == "VALID_VALUES":
        print("Найден индекс:", i)
