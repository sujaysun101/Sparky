import { Router, type IRouter } from "express";
import healthRouter from "./health";
import projectsRouter from "./projects";
import workspacesRouter from "./workspaces";
import assistRouter from "./assist";
import feedbackRouter from "./feedback";
import adminRouter from "./admin";

const router: IRouter = Router();

router.use(healthRouter);
router.use(adminRouter);
router.use(workspacesRouter);
router.use(assistRouter);
router.use(projectsRouter);
router.use(feedbackRouter);

export default router;
