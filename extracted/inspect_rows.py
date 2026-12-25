import marshal
import types
import dis

root = marshal.loads(open(r"C:\PokerFix\extracted\poker_pc.pyc", "rb").read())
wanted = {"rebuild_rows", "_view_record"}

def walk(code):
    for item in code.co_consts:
        if isinstance(item, types.CodeType):
            if item.co_name in wanted:
                print("\n" + "=" * 60)
                print(item.co_name, "строка", item.co_firstlineno)
                dis.dis(item)
            walk(item)

walk(root)
