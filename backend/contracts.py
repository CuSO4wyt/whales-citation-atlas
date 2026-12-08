"""The same selection contract travels from the coordinator to SQL and the browser."""
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

FieldName = Annotated[str, StringConstraints(strict=True, strip_whitespace=True, min_length=1)]


class SelectionReadout(BaseModel):
    model_config = ConfigDict(extra="forbid")
    table: FieldName
    columns: list[FieldName] = Field(min_length=1)

    def check_columns(self, columns):
        fields = columns.get(self.table, ())
        missing = [field for field in self.columns if field not in fields]
        if missing:
            raise ValueError(f"Planned selection requires {self.table} with fields {', '.join(missing)}.")
