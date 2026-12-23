import os
import re
from importlib import import_module
from importlib.util import find_spec
from pkgutil import iter_modules

from app import modules
from app.modules.base import Module, Widget


class Registry:
    def __init__(self, definitions, disabled=()):
        self.modules: dict[str, Module] = {}
        self.widgets: dict[str, Widget] = {}
        self.disabled = frozenset(disabled)
        section_ids = set()
        for module in definitions:
            if module.id in self.modules or not re.fullmatch('[a-z][a-z0-9_-]*', module.id) or module.version != 1:
                raise ValueError(f'Invalid, duplicate or incompatible module: {module.id}')
            self.modules[module.id] = module
            for section in module.sections:
                if section.id in section_ids:
                    raise ValueError(f'Duplicate section: {section.id}')
                section_ids.add(section.id)
            if module.settings:
                module.settings.model_json_schema()
            for widget in module.widgets:
                if (widget.type in self.widgets or not widget.type.startswith(module.id + '.')
                        or not re.fullmatch(r'[a-z][a-z0-9_-]*\.[a-z0-9_.-]+', widget.type)
                        or not all(3 <= n <= 12 for n in widget.size)
                        or widget.schema_version < 1 or (widget.requires_integration and not module.connections)):
                    raise ValueError(f'Invalid or duplicate widget: {widget.type}')
                self.widgets[widget.type] = widget

    def active(self):
        return (module for module in self.modules.values() if module.id not in self.disabled)

    def allowed(self, key, user):
        widget = self.widgets.get(key)
        if not widget or key.split('.')[0] in self.disabled or (widget.admin_only and user.role != 'admin'):
            return None
        return widget


def discover():
    for package in iter_modules(modules.__path__, modules.__name__ + '.'):
        path = package.name + '.module'
        if package.ispkg and find_spec(path):
            package = import_module(path)
            if hasattr(package, 'definitions'):
                yield from package.definitions
            else:
                yield package.definition


registry = Registry(discover(), (value.strip() for value in os.getenv('DOCK_DISABLED_MODULES', '').split(',')))
