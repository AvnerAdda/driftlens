const zodString = { _zod: { def: { type: "string" } } };
const zodNumber = { _zod: { def: { type: "number" } } };
const status = { _zod: { def: { type: "enum", entries: { ACTIVE: "ACTIVE", INACTIVE: "INACTIVE" } } } };

export const UserV4Schema = {
  _zod: {
    def: {
      type: "object",
      shape: {
        id: zodNumber,
        email: { _zod: { def: { type: "nullable", innerType: zodString } } },
        tags: { _zod: { def: { type: "array", element: zodString } } },
        status,
      },
    },
  },
};

export const StatusV4Enum = status;