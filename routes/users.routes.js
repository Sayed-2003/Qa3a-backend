const router = require("express").Router();
const verifyToken = require('../middleware/verifyToken')
const authorizeRoles = require('../middleware/authorizeRoles')
const validateObjectId = require('../middleware/validateObjectId')
const User = require('../models/User')

// All routes here are for the admin only
router.use(verifyToken, authorizeRoles('admin'))


// get all users
router.get('/', async (req, res) => {
    try{
        const allUsers = await User.find().sort({ createdAt: -1 })
        res.status(200).json(allUsers)
    }catch(err){
        console.log(err)
        res.status(500).json({ message: "Internal Server Error" })
    }
})


// change the role of a user (student / instructor / admin)
router.put('/:id/role', validateObjectId, async (req, res) => {
    try{
        const { role } = req.body
        const allowedRoles = ["student", "instructor", "admin"]

        if (!allowedRoles.includes(role)) {
            return res.status(400).json({ message: "Role must be student, instructor or admin" })
        }

        // admin should not remove his own admin role by mistake
        if (req.params.id === req.user._id) {
            return res.status(400).json({ message: "You can't change your own role" })
        }

        const updatedUser = await User.findByIdAndUpdate(req.params.id, { role }, { returnDocument: "after" })
        if (!updatedUser) {
            return res.status(404).json({ message: "User not found" })
        }
        res.status(200).json(updatedUser)
    }catch(err){
        console.log(err)
        res.status(500).json({ message: "Internal Server Error" })
    }
})


// enable or disable a user account
router.put('/:id/status', validateObjectId, async (req, res) => {
    try{
        const { isActive } = req.body

        if (typeof isActive !== "boolean") {
            return res.status(400).json({ message: "isActive must be true or false" })
        }

        if (req.params.id === req.user._id) {
            return res.status(400).json({ message: "You can't disable your own account" })
        }

        const updatedUser = await User.findByIdAndUpdate(req.params.id, { isActive }, { returnDocument: "after" })
        if (!updatedUser) {
            return res.status(404).json({ message: "User not found" })
        }
        res.status(200).json(updatedUser)
    }catch(err){
        console.log(err)
        res.status(500).json({ message: "Internal Server Error" })
    }
})

module.exports = router;
