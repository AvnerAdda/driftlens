import { z } from "zod";
import { userBase } from "@lib/user-base";

export const UserSchema = userBase.extend({
  nickname: z.string().nullish(),
});
