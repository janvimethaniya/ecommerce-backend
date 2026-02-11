require("dotenv").config();

const port = process.env.PORT || 7000;
const express = require("express");
const app = express();
const mongoose = require("mongoose");
const multer = require("multer");
const path = require("path");
const cors = require("cors");
const fs = require("fs");
const jwt = require("jsonwebtoken");
const Stripe = require("stripe");
const bcrypt = require("bcryptjs");

const JWT_SECRET = "secret_ecom";
const stripe = new Stripe(process.env.STRIPE_SECRET);

app.use(express.json());
app.use(cors({
  origin: "*",
  credentials: true,
  optionsSuccessStatus: 200
}));

// Add CORS headers explicitly
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

/* ================= FOLDER ================= */
if (!fs.existsSync("./upload/images")) {
  fs.mkdirSync("./upload/images", { recursive: true });
}

/* ================= DATABASE ================= */
mongoose
  .connect("mongodb://127.0.0.1:27017/ecommerce")
  .then(() => console.log("MongoDB Connected"))
  .catch((err) => console.log(err));

/* ================= ROOT ================= */
app.get("/", (req, res) => {
  res.send("Server Running");
});

/* ================= MULTER ================= */
const storage = multer.diskStorage({
  destination: "./upload/images",
  filename: (req, file, cb) => {
    cb(null, file.fieldname + "_" + Date.now() + path.extname(file.originalname));
  },
});
const upload = multer({ storage });

app.use("/images", express.static("upload/images"));

app.post("/upload", upload.single("product"), (req, res) => {
  res.json({
    success: 1,
    image_url: `http://localhost:${port}/images/${req.file.filename}`,
  });
});

/* ================= PRODUCT ================= */
const Product = mongoose.model("Product", {
  id: Number,
  name: String,
  image: String,
  category: String,
  new_price: Number,
  old_price: Number,
});

app.post("/addproduct", async (req, res) => {
  const products = await Product.find({});
  const id = products.length ? products[products.length - 1].id + 1 : 1;

  const product = new Product({ id, ...req.body });
  await product.save();

  res.json({ success: true, product });
});

app.get("/allproducts", async (req, res) => {
  res.json(await Product.find({}));
});

/* ================= USER ================= */
const Users = mongoose.model("Users", {
  name: String,
  email: String,
  password: String,
  cartData: Object,
});

/* ================= REGISTER ================= */
app.post("/signup", async (req, res) => {
  const { username, email, password } = req.body;

  if (!username || !email || !password) {
    return res.json({ success: false, message: "All fields required" });
  }

  const existingUser = await Users.findOne({ email });
  if (existingUser) {
    return res.json({ success: false, message: "User already exists" });
  }

  // 🔐 HASH PASSWORD
  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(password, salt);

  const user = new Users({
    name: username,
    email,
    password: hashedPassword,
  });

  await user.save();

  console.log("HASHED PASSWORD SAVED:", hashedPassword);

  const token = jwt.sign({ user: { id: user._id } }, JWT_SECRET);

  res.json({ success: true, token });
});

/* ================= LOGIN ================= */
app.post("/login", async (req, res) => {
  const { email, password } = req.body;

  const user = await Users.findOne({ email });
  if (!user) {
    return res.json({ success: false, message: "Invalid credentials" });
  }

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    return res.json({ success: false, message: "Invalid credentials" });
  }

  const token = jwt.sign({ user: { id: user._id } }, JWT_SECRET);
  res.json({ success: true, token });
});


/* ================= AUTH ================= */
const fetchUser = (req, res, next) => {
  const token = req.header("auth-token");
  if (!token) return res.status(401).send("No Token");

  try {
    const data = jwt.verify(token, JWT_SECRET);
    req.user = data.user;
    next();
  } catch {
    res.status(401).send("Invalid Token");
  }
};

/* ================= ADMIN LOGIN ================= */
const ADMIN_EMAIL = "admin@gmail.com";
const ADMIN_PASSWORD = "admin123";

app.post("/admin/login", (req, res) => {
  console.log("Admin login attempt received:", req.body);
  
  try {
    const { email, password } = req.body;
    
    if (!email || !password) {
      return res.status(400).json({ 
        success: false, 
        message: "Email and password are required" 
      });
    }

    // Check admin credentials
    if (email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
      const token = jwt.sign(
        { admin: { id: "admin", name: "Admin" } },
        JWT_SECRET,
        { expiresIn: "7d" }
      );
      
      console.log("Admin login successful, token generated");
      return res.json({
        success: true,
        token,
        admin: { id: "admin", name: "Admin" },
      });
    }

    console.log("Admin login failed - invalid credentials");
    return res.status(401).json({ 
      success: false, 
      message: "Invalid email or password" 
    });
  } catch (err) {
    console.error("Admin login error:", err);
    res.status(500).json({ 
      success: false, 
      error: err.message 
    });
  }
});

/* ================= CART ================= */
app.post("/addtocart", fetchUser, async (req, res) => {
  const user = await Users.findById(req.user.id);
  user.cartData[req.body.itemId] += 1;
  await user.save();
  res.send("Added");
}); 
/* ================= REMOVE FROM CART ================= */
/* ================= REMOVE PRODUCT ================= */
app.post("/removeproduct", async (req, res) => {
  try {
    const result = await Product.findOneAndDelete({ id: req.body.id });

    if (!result) {
      return res.json({ success: false, message: "Product not found" });
    }

    res.json({ success: true, message: "Product removed" });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/getcart", fetchUser, async (req, res) => {
  const user = await Users.findById(req.user.id);
  res.json(user.cartData);
});

/* ================= ORDERS ================= */
const Orders = mongoose.model("Orders", {
  userId: String,
  cartItems: Array,
  totalAmount: Number,
  paymentId: String,
  status: String,
  address: Object,
  date: { type: Date, default: Date.now },
});

/* ================= ORDER TRACKING/ENTRIES ================= */
const OrderEntry = mongoose.model("OrderEntry", {
  orderId: String,
  action: String,
  description: String,
  timestamp: { type: Date, default: Date.now },
  notes: String,
});

/* ================= ADD ORDER ENTRY ================= */
app.post("/add-order-entry", async (req, res) => {
  try {
    const { orderId, action, description, notes } = req.body;

    if (!orderId || !action) {
      return res.json({ success: false, message: "Missing required fields" });
    }

    const entry = new OrderEntry({
      orderId,
      action,
      description: description || getActionDescription(action),
      notes: notes || "",
    });

    await entry.save();
    res.json({ success: true, entry });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/* ================= GET ORDER ENTRIES ================= */
app.get("/order-entries/:orderId", async (req, res) => {
  try {
    const entries = await OrderEntry.find({ orderId: req.params.orderId }).sort({ timestamp: 1 });
    res.json(entries);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ================= GET ACTION DESCRIPTION ================= */
const getActionDescription = (action) => {
  const descriptions = {
    order_placed: "Order has been placed successfully",
    payment_received: "Payment received and confirmed",
    processing: "Order is being processed",
    packed: "Order has been packed",
    shipped: "Order has been shipped",
    in_transit: "Order is in transit",
    out_for_delivery: "Order is out for delivery",
    delivered: "Order has been delivered",
    cancelled: "Order has been cancelled",
    returned: "Order has been returned",
  };
  return descriptions[action] || action;
};

/* ================= PAYMENT ================= */
/* ================= UPI PAYMENT ================= */
app.post("/create-payment", fetchUser, async (req, res) => {
  try {
    const { amount } = req.body;

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amount * 100,
      currency: "inr",
      payment_method_types: ["card"], // Only card for Stripe
    });

    res.json({
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
    });
  } catch (err) {
    console.log(err);
    res.status(500).json({ error: err.message });
  }
});

/* ================= CHECK PAYMENT STATUS ================= */
app.post("/check-payment", fetchUser, async (req, res) => {
  try {
    const { paymentIntentId } = req.body;

    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);

    res.json({ status: paymentIntent.status }); // "succeeded" or "requires_payment_method" etc.
  } catch (err) {
    console.log(err);
    res.status(500).json({ error: err.message });
  }
});

/* ================= SAVE ORDER ================= */
// app.post("/save-order", async (req, res) => {
//   try {
//     let userId = null;
//     const token = req.header("auth-token");

//     if (token) {
//       const data = jwt.verify(token, JWT_SECRET);
//       userId = data.user.id;
//     }

//     const { cartItems, totalAmount, paymentId, status, address } = req.body;

//     if (status !== "succeeded" && status !== "cod") {
//       return res.json({ success: false });
//     }

//     const order = new Orders({
//       userId,
//       cartItems,
//       totalAmount,
//       paymentId,
//       status,
//       address,
//     });

//     await order.save();
//     res.json({ success: true });
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });

/* ================= SAVE ORDER ================= */
app.post("/save-order", fetchUser, async (req, res) => {
  try {
    const { cartItems, totalAmount, paymentId, status, address } = req.body;

    const order = new Orders({
      userId: req.user.id,
      cartItems,
      totalAmount,
      paymentId,
      status: status || "order_placed",
      address,
    });

    await order.save();
    
    // Add order_placed tracking entry
    const entry = new OrderEntry({
      orderId: order._id.toString(),
      action: "order_placed",
      description: "Your order has been placed successfully",
    });
    await entry.save();
    
    res.json({ success: true, orderId: order._id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ================= GET MY ORDERS ================= */
app.get("/my-orders", fetchUser, async (req, res) => {
  try {
    const orders = await Orders.find({ userId: req.user.id }).sort({ date: -1 });
    res.json({ success: true, orders });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


/* ================= ADMIN ORDERS ================= */
app.get("/admin/orders", async (req, res) => {
  try {
    const orders = await Orders.find().sort({ date: -1 });
    res.json(orders);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
/* ================= UPDATE ORDER STATUS ================= */
app.put("/admin/order-status/:id", async (req, res) => {
  try {
    const { status } = req.body;

    await Orders.findByIdAndUpdate(req.params.id, { status });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
/* ================= SERVER ================= */
app.listen(port, () =>
  console.log(`Server running on http://localhost:${port}`)
);
