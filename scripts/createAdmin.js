// Run this one time to create the first admin account:  npm run seed:admin
// (nobody can sign up as admin from the website)
const dotenv = require("dotenv").config()
const mongoose = require("mongoose")
const bcrypt = require("bcrypt")
const User = require("../models/User")

async function createAdmin() {
    try{
        await mongoose.connect(process.env.MONGODB_URI)

        const username = process.env.ADMIN_USERNAME || "admin"
        const email = process.env.ADMIN_EMAIL || "admin@school.com"
        const password = process.env.ADMIN_PASSWORD || "admin123"

        const userExists = await User.findOne({ username })
        if (userExists) {
            console.log(`Admin "${username}" already exists`)
        } else {
            await User.create({
                username,
                email,
                hashedPassword: await bcrypt.hash(password, 12),
                role: "admin"
            })
            console.log(`Admin "${username}" created`)
        }
    }catch(err){
        console.log("Error Occured", err)
    }
    await mongoose.disconnect()
}

createAdmin()
