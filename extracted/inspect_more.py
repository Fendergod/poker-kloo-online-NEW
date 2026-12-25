import marshal
import types
import dis

path = r"C:\PokerFix\extracted\poker_pc.pyc"
root = marshal.loads(open(path, "rb").read())

wanted = {
    "_refresh_cells",
    "_rebuild_for_orientation",
    "_get_orientation"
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
