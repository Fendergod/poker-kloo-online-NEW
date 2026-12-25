import marshal
import types

path = r"C:\PokerFix\extracted\poker_pc.pyc"
code = marshal.loads(open(path, "rb").read())

todo = [code]
while todo:
    obj = todo.pop()
    if isinstance(obj, types.CodeType):
        name = obj.co_name.lower()
        if any(word in name for word in ("leader", "chance", "valid", "save", "load", "image", "paint")):
            print(obj.co_name, "line:", obj.co_firstlineno)
        todo.extend(x for x in obj.co_consts if isinstance(x, types.CodeType))
