"""Arithmetic on preceding cells. No scripting or function calls."""

import math
import re


def calculate(source, values, validate=False):
    source = source.replace(" ", "")
    tokens = re.findall(r"[A-F]|[0-9]+(?:\.[0-9]+)?|[-+*/()]", source)
    if not 0 < len(tokens) <= 64 or "".join(tokens) != source:
        raise ValueError("invalid formula")
    pos = 0

    def consume(chars):
        nonlocal pos
        if pos < len(tokens) and tokens[pos] in chars:
            pos += 1
            return tokens[pos - 1]

    def atom():
        nonlocal pos
        if consume(["-"]):
            return -atom()
        if consume(["("]):
            val = expression()
            if not consume([")"]):
                raise ValueError()
            return val
        if pos >= len(tokens):
            raise ValueError()
        token = tokens[pos]
        pos += 1
        if token in list("ABCDEF"):
            i = ord(token) - 65
            if i >= len(values) or type(values[i]) not in (int, float):
                raise ValueError("unavailable input")
            return values[i]
        val = float(token)
        if not math.isfinite(val):
            raise ValueError()
        return val

    def term():
        x = atom()
        while op := consume(["*", "/"]):
            y = atom()
            if not validate:
                if op == "/" and not y:
                    raise ValueError("divide by zero")
                x = x * y if op == "*" else x / y
        return x

    def expression():
        x = term()
        while op := consume(["+", "-"]):
            y = term()
            x = x + y if op == "+" else x - y
        return x

    result = expression()
    if pos != len(tokens) or not math.isfinite(result):
        raise ValueError()
    return result
