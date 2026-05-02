import { useEffect, useState } from "react";
import {
  Alert,
  AppBar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Container,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Toolbar,
  Typography
} from "@mui/material";
import { BrowserRouter, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { getNotifications, getPriorityNotifications } from "./api";
import { logger } from "./logger";

const types = ["All", "Placement", "Result", "Event"];

function getViewed() {
  const saved = localStorage.getItem("viewed-notifications");
  return saved ? JSON.parse(saved) : [];
}

function saveViewed(list) {
  localStorage.setItem("viewed-notifications", JSON.stringify(list));
}

function Controls({ type, setType, limit, setLimit, page, setPage, priority }) {
  return (
    <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
      <Field label="Type" value={type} setValue={setType} options={types} />
      <Field label={priority ? "Top N" : "Limit"} value={limit} setValue={setLimit} options={priority ? ["10", "15", "20"] : ["10", "20", "50"]} />
      {!priority ? <Field label="Page" value={page} setValue={setPage} options={["1", "2", "3", "4", "5"]} /> : null}
    </Stack>
  );
}

function Field({ label, value, setValue, options }) {
  return (
    <FormControl sx={{ minWidth: 140 }}>
      <InputLabel>{label}</InputLabel>
      <Select value={value} label={label} onChange={(e) => setValue(e.target.value)}>
        {options.map((item) => (
          <MenuItem key={item} value={item}>{item}</MenuItem>
        ))}
      </Select>
    </FormControl>
  );
}

function List({ title, subtitle, priority }) {
  const [items, setItems] = useState([]);
  const [type, setType] = useState("All");
  const [limit, setLimit] = useState("10");
  const [page, setPage] = useState("1");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [viewed, setViewed] = useState(getViewed());

  useEffect(() => {
    let stop = false;

    async function load() {
      try {
        setLoading(true);
        setError("");

        const data = priority
          ? await getPriorityNotifications({ notification_type: type, limit })
          : await getNotifications({ notification_type: type, limit, page });

        if (!stop) {
          setItems(data.notifications || []);
        }
      } catch (error) {
        if (!stop) {
          setError(error.message);
        }
        logger.error("api", `${title} failed`).catch(() => {});
      }

      if (!stop) {
        setLoading(false);
      }
    }

    load();
    return function () {
      stop = true;
    };
  }, [priority, type, limit, page, title]);

  function markViewed(id) {
    if (viewed.includes(id)) {
      return;
    }

    const next = [...viewed, id];
    setViewed(next);
    saveViewed(next);
  }

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h4" sx={{ fontWeight: 700, mb: 1 }}>{title}</Typography>
        <Typography color="text.secondary">{subtitle}</Typography>
      </Box>
      <Paper sx={{ p: 2 }}>
        <Controls
          type={type}
          setType={setType}
          limit={limit}
          setLimit={setLimit}
          page={page}
          setPage={setPage}
          priority={priority}
        />
      </Paper>
      {loading ? <Paper sx={{ p: 3 }}>Loading...</Paper> : null}
      {error ? <Alert severity="error">{error}</Alert> : null}
      {!loading && !error && items.length === 0 ? <Alert severity="info">No notifications found.</Alert> : null}
      {!loading && !error ? (
        <Stack spacing={2}>
          {items.map((item) => (
            <Card key={item.ID} sx={{ borderLeft: viewed.includes(item.ID) ? "4px solid #94a3b8" : "4px solid #2563eb" }}>
              <CardContent>
                <Stack spacing={2}>
                  <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1}>
                    <Stack direction="row" spacing={1}>
                      <Chip label={item.Type} color={item.Type === "Placement" ? "primary" : "default"} />
                      <Chip label={viewed.includes(item.ID) ? "Viewed" : "New"} color={viewed.includes(item.ID) ? "default" : "success"} />
                    </Stack>
                    <Typography color="text.secondary">{item.Timestamp}</Typography>
                  </Stack>
                  <Typography variant="h6">{item.Message}</Typography>
                  <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={2}>
                    <Typography variant="body2" color="text.secondary">ID: {item.ID}</Typography>
                    <Button variant="outlined" onClick={() => markViewed(item.ID)}>Mark Viewed</Button>
                  </Stack>
                </Stack>
              </CardContent>
            </Card>
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}

function Shell() {
  const location = useLocation();

  useEffect(() => {
    logger.info("page", location.pathname).catch(() => {});
  }, [location.pathname]);

  return (
    <>
      <AppBar position="sticky" color="inherit" elevation={0}>
        <Toolbar sx={{ gap: 2, borderBottom: "1px solid #d8deeb" }}>
          <Typography variant="h6" sx={{ flexGrow: 1, fontWeight: 700 }}>Campus Notifications</Typography>
          <Button component={NavLink} to="/" color="inherit">All Notifications</Button>
          <Button component={NavLink} to="/priority" color="inherit">Priority Inbox</Button>
        </Toolbar>
      </AppBar>
      <Container maxWidth="lg" sx={{ py: 4 }}>
        <Routes>
          <Route path="/" element={<List title="All Notifications" subtitle="All items from the server." priority={false} />} />
          <Route path="/priority" element={<List title="Priority Inbox" subtitle="Top notifications by type weight and recency." priority={true} />} />
        </Routes>
      </Container>
    </>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Shell />
    </BrowserRouter>
  );
}
