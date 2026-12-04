import { Router, type IRouter } from "express";
import { guest } from "../middlewares/guest";
import { assistStatus } from "../lib/assist";

const router: IRouter = Router();
router.use(guest);

router.get("/assist/status", async (req, res): Promise<void> => {
  res.json(await assistStatus({ kind: req.owner.kind, id: req.owner.id }));
});

export default router;
